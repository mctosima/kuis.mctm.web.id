package login

import (
	"cmp"
	"context"
	"slices"
	"sync"
	"time"
)

// Memory keeps accounts until the server stops, for development without a database.
type Memory struct {
	mu       sync.Mutex
	users    map[string]User // by Google's number
	sessions map[string]memorySession
	requests map[int64]Request // by user
	open     bool
}

type memorySession struct {
	sub  string
	ends time.Time
}

func NewMemory() *Memory {
	return &Memory{users: map[string]User{}, sessions: map[string]memorySession{}, requests: map[int64]Request{}}
}

func (m *Memory) SignIn(_ context.Context, p Profile, tokenHash []byte, lasts time.Duration) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	u, known := m.users[p.Sub]
	if !known {
		u = User{ID: int64(len(m.users) + 1), Role: Player}
	}
	u.Email, u.Name = p.Email, p.Name
	m.users[p.Sub] = u
	m.sessions[string(tokenHash)] = memorySession{sub: p.Sub, ends: time.Now().Add(lasts)}
	return u, nil
}

func (m *Memory) Session(_ context.Context, tokenHash []byte) (User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s, known := m.sessions[string(tokenHash)]
	if !known || !time.Now().Before(s.ends) {
		return User{}, ErrNoSession
	}
	return m.users[s.sub], nil
}

func (m *Memory) SignOut(_ context.Context, tokenHash []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, string(tokenHash))
	return nil
}

// user returns the Google number and the account with this ID.
func (m *Memory) user(id int64) (string, User, bool) {
	for sub, u := range m.users {
		if u.ID == id {
			return sub, u, true
		}
	}
	return "", User{}, false
}

func (m *Memory) HostRequest(_ context.Context, user int64) (Request, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.requests[user], nil
}

func (m *Memory) Ask(_ context.Context, user int64, name, institution string) (Request, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, u, known := m.user(user)
	if !known {
		return Request{}, ErrNoApplicant
	}
	waiting := 0
	for _, r := range m.requests {
		if r.Status == Waiting {
			waiting++
		}
	}
	now := time.Now()
	if err := MayAsk(m.open, u.Role, m.requests[user], waiting, now); err != nil {
		return m.requests[user], err
	}
	m.requests[user] = Request{Status: Waiting, Name: name, Institution: institution, AskedAt: &now, Version: m.requests[user].Version + 1}
	return m.requests[user], nil
}

func (m *Memory) Applicants(context.Context) ([]Applicant, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := []Applicant{}
	for _, u := range m.users {
		if r := m.requests[u.ID]; r.Status != "" || u.Role == Host {
			list = append(list, applicantOf(u, r))
		}
	}
	rank := map[Status]int{Waiting: 0, Approved: 1}
	at := func(a Applicant) (int, time.Time) {
		group, known := rank[a.Status]
		if !known {
			group = 2
		}
		when := time.Time{}
		for _, t := range []*time.Time{a.DecidedAt, a.AskedAt} {
			if t != nil && when.IsZero() {
				when = *t
			}
		}
		return group, when
	}
	slices.SortFunc(list, func(a, b Applicant) int {
		groupA, whenA := at(a)
		groupB, whenB := at(b)
		return cmp.Or(cmp.Compare(groupA, groupB), whenB.Compare(whenA), cmp.Compare(b.User, a.User))
	})
	return list[:min(len(list), MaxApplicants)], nil
}

func applicantOf(u User, r Request) Applicant {
	return AsApplicant(Applicant{User: u.ID, Request: r, Email: u.Email, Google: u.Name})
}

func (m *Memory) Decide(_ context.Context, user int64, seen int, d Decision) (Applicant, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	sub, u, known := m.user(user)
	if !known {
		return Applicant{}, false, ErrNoApplicant
	}
	next, changed, err := d.On(u.Role, m.requests[user], seen)
	if err != nil || !changed {
		return applicantOf(u, m.requests[user]), false, err
	}
	a := applicantOf(u, m.requests[user])
	now := time.Now()
	a.Status, a.DecidedAt, a.Version = next, &now, a.Version+1
	m.requests[user] = a.Request
	if u.Role = Player; next == Approved {
		u.Role = Host
	}
	m.users[sub] = u
	return a, true, nil
}

func (m *Memory) RequestsOpen(context.Context) (bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.open, nil
}

func (m *Memory) OpenRequests(_ context.Context, open bool) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.open = open
	return nil
}
