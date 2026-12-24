package login

import (
	"context"
	"sync"
	"time"
)

// Memory keeps accounts until the server stops, for development without a database.
type Memory struct {
	mu       sync.Mutex
	users    map[string]User // by Google's number
	sessions map[string]memorySession
}

type memorySession struct {
	sub  string
	ends time.Time
}

func NewMemory() *Memory {
	return &Memory{users: map[string]User{}, sessions: map[string]memorySession{}}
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
