package store

import (
	"context"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"kuis/internal/login"
)

var _ login.Accounts = (*Store)(nil)

const deskTimeout = 8 * time.Second

// accounts is a copy of all sessions that have not ended. Anyone on the internet can
// send a made-up session, so checking one must never reach the database, where it
// would compete with the answers of a class. The copy is right because only one
// server runs per database.
type accounts struct {
	roles sync.RWMutex // held by a login from reading the role until it is in the copy, and by Decide to change it

	mu       sync.Mutex
	users    map[int64]login.User
	sessions map[string]session
}

type session struct {
	user int64
	ends time.Time
}

func loadAccounts(ctx context.Context, pool *pgxpool.Pool) (*accounts, error) {
	a := &accounts{users: map[int64]login.User{}, sessions: map[string]session{}}
	rows, err := pool.Query(ctx, `
		select s.token_hash, extract(epoch from s.expires_at - now())::float8, u.id, u.email, u.name, u.role
		from kuis.sessions s join kuis.users u on u.id = s.user_id where s.expires_at > now()`)
	if err != nil {
		return nil, err
	}
	var hash []byte
	var left float64
	var u login.User
	_, err = pgx.ForEachRow(rows, []any{&hash, &left, &u.ID, &u.Email, &u.Name, &u.Role}, func() error {
		a.users[u.ID] = u
		a.sessions[string(hash)] = session{u.ID, time.Now().Add(time.Duration(left * float64(time.Second)))}
		return nil
	})
	return a, err
}

// SignIn creates or updates the user, opens a session, and clears old sessions.
func (s *Store) SignIn(ctx context.Context, p login.Profile, tokenHash []byte, lasts time.Duration) (u login.User, err error) {
	ctx, cancel := patient(ctx)
	defer cancel()
	s.accounts.roles.RLock()
	defer s.accounts.roles.RUnlock()
	batch := &pgx.Batch{}
	batch.Queue(`delete from kuis.sessions where expires_at <= now()`)
	batch.Queue(`
		insert into kuis.users (google_sub, email, name) values ($1, $2, $3)
		on conflict (google_sub) do update set email = excluded.email, name = excluded.name, last_login_at = now()
		returning id, email, name, role`, p.Sub, p.Email, p.Name,
	).QueryRow(func(row pgx.Row) error { return row.Scan(&u.ID, &u.Email, &u.Name, &u.Role) })
	batch.Queue(`
		insert into kuis.sessions (token_hash, user_id, expires_at)
		select $1, id, now() + $3::float8 * interval '1 second' from kuis.users where google_sub = $2`,
		tokenHash, p.Sub, lasts.Seconds())
	if err := s.desk.SendBatch(ctx, batch).Close(); err != nil {
		return login.User{}, err
	}
	a, now := s.accounts, time.Now()
	a.mu.Lock()
	defer a.mu.Unlock()
	for hash, old := range a.sessions {
		if !now.Before(old.ends) {
			delete(a.sessions, hash)
		}
	}
	a.users[u.ID] = u
	a.sessions[string(tokenHash)] = session{u.ID, now.Add(lasts)}
	return u, nil
}

func (s *Store) Session(_ context.Context, tokenHash []byte) (login.User, error) {
	a := s.accounts
	a.mu.Lock()
	defer a.mu.Unlock()
	known, ok := a.sessions[string(tokenHash)]
	if !ok || !time.Now().Before(known.ends) {
		return login.User{}, login.ErrNoSession
	}
	return a.users[known.user], nil
}

func (s *Store) SignOut(ctx context.Context, tokenHash []byte) error {
	if _, err := s.Session(ctx, tokenHash); err != nil {
		return nil // nothing to end
	}
	ctx, cancel := patient(ctx)
	defer cancel()
	if _, err := s.desk.Exec(ctx, `delete from kuis.sessions where token_hash = $1`, tokenHash); err != nil {
		return err
	}
	s.accounts.mu.Lock()
	defer s.accounts.mu.Unlock()
	delete(s.accounts.sessions, string(tokenHash))
	return nil
}

// patient finishes a query even when the browser leaves: a logout must not get lost.
// Queries for accounts and "My quizzes" have their own connections (desk), so whatever
// happens to them leaves the answers of a class alone.
func patient(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), deskTimeout)
}
