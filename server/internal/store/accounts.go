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

const accountTimeout = 5 * time.Second

// accounts is a copy of all sessions that have not ended. Anyone on the internet can
// send a made-up session, so checking one must never reach the database, where it
// would compete with the answers of a class. The copy is right because only one
// server runs per database.
type accounts struct {
	desk chan struct{} // holds one token: accounts use one connection at a time

	mu       sync.Mutex
	users    map[int64]login.User
	sessions map[string]session
}

type session struct {
	user int64
	ends time.Time
}

func loadAccounts(ctx context.Context, pool *pgxpool.Pool) (*accounts, error) {
	a := &accounts{desk: make(chan struct{}, 1), users: map[int64]login.User{}, sessions: map[string]session{}}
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
	if err := s.query(ctx, func(ctx context.Context) error { return s.pool.SendBatch(ctx, batch).Close() }); err != nil {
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
	if err := s.query(ctx, func(ctx context.Context) error {
		_, err := s.pool.Exec(ctx, `delete from kuis.sessions where token_hash = $1`, tokenHash)
		return err
	}); err != nil {
		return err
	}
	s.accounts.mu.Lock()
	defer s.accounts.mu.Unlock()
	delete(s.accounts.sessions, string(tokenHash))
	return nil
}

// query runs one query at a time, so that many logins at once leave the other
// connections to the answers of a class. It finishes a query even when the browser leaves. Cutting one off closes its
// connection, which then counts for some time after the query.
func (s *Store) query(ctx context.Context, run func(ctx context.Context) error) error {
	select {
	case s.accounts.desk <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-s.accounts.desk }()
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), accountTimeout)
	defer cancel()
	return run(ctx)
}
