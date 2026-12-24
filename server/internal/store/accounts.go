package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"kuis/internal/login"
)

var _ login.Accounts = (*Store)(nil)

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
	err = s.pool.SendBatch(ctx, batch).Close()
	return u, err
}

func (s *Store) Session(ctx context.Context, tokenHash []byte) (u login.User, err error) {
	err = s.pool.QueryRow(ctx, `
		select u.id, u.email, u.name, u.role from kuis.sessions s join kuis.users u on u.id = s.user_id
		where s.token_hash = $1 and s.expires_at > now()`, tokenHash).Scan(&u.ID, &u.Email, &u.Name, &u.Role)
	if errors.Is(err, pgx.ErrNoRows) {
		err = login.ErrNoSession
	}
	return u, err
}

func (s *Store) SignOut(ctx context.Context, tokenHash []byte) error {
	_, err := s.pool.Exec(ctx, `delete from kuis.sessions where token_hash = $1`, tokenHash)
	return err
}
