package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"kuis/internal/login"
)

// asked are the columns of a request, which are null when the account never asked.
const asked = `coalesce(r.status, ''), coalesce(r.name, ''), coalesce(r.institution, ''), r.asked_at, r.decided_at, coalesce(r.version, 0)`

// oneAtATime makes everything that changes requests wait for each other until the end of its transaction.
const oneAtATime = `select pg_advisory_xact_lock(hashtext('kuis.host_requests'))`

func requestInto(r *login.Request) []any {
	return []any{&r.Status, &r.Name, &r.Institution, &r.AskedAt, &r.DecidedAt, &r.Version}
}

func (s *Store) HostRequest(ctx context.Context, user int64) (r login.Request, err error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	err = s.desk.QueryRow(ctx, `select `+asked+` from kuis.host_requests r where user_id = $1`, user).Scan(requestInto(&r)...)
	if errors.Is(err, pgx.ErrNoRows) {
		err = nil
	}
	return r, err
}

// Ask lets one request in at a time, so that many at the same moment cannot all take the last place, nor one account ask twice.
func (s *Store) Ask(ctx context.Context, user int64, name, institution string) (r login.Request, err error) {
	ctx, cancel := patient(ctx)
	defer cancel()
	err = pgx.BeginFunc(ctx, s.desk, func(tx pgx.Tx) error {
		var open bool
		var waiting int
		var role login.Role
		var now time.Time
		batch := &pgx.Batch{}
		batch.Queue(oneAtATime)
		// A statement of its own, to see what others stored before they gave up the lock. Decide takes the same one.
		batch.Queue(`
			select u.role, (select requests_open from kuis.site), (select count(*) from kuis.host_requests where status = 'waiting'), now(), `+asked+`
			from kuis.users u left join kuis.host_requests r on r.user_id = u.id where u.id = $1`, user,
		).QueryRow(func(row pgx.Row) error {
			return row.Scan(append([]any{&role, &open, &waiting, &now}, requestInto(&r)...)...)
		})
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return err
		}
		if err := login.MayAsk(open, role, r, waiting, now); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			insert into kuis.host_requests as r (user_id, name, institution) values ($1, $2, $3)
			on conflict (user_id) do update set name = excluded.name, institution = excluded.institution, status = 'waiting', asked_at = now(), decided_at = null, version = r.version + 1
			returning `+asked, user, name, institution).Scan(requestInto(&r)...)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		err = login.ErrNoApplicant
	}
	return r, err
}

// applicants also finds hosts who never asked, because their role was given by hand.
const applicants = `
	select u.id, u.email, u.name, u.role, ` + asked + `
	from kuis.users u left join kuis.host_requests r on r.user_id = u.id`

func readApplicant(row pgx.CollectableRow) (a login.Applicant, err error) {
	a, _, err = scanApplicant(row)
	return login.AsApplicant(a), err
}

func scanApplicant(row pgx.Row) (a login.Applicant, role login.Role, err error) {
	err = row.Scan(append([]any{&a.User, &a.Email, &a.Google, &role}, requestInto(&a.Request)...)...)
	return a, role, err
}

func (s *Store) Applicants(ctx context.Context) ([]login.Applicant, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	rows, err := s.desk.Query(ctx, applicants+`
		where u.role = 'host' or r.user_id is not null
		order by case when r.status = 'waiting' then 0 when u.role = 'host' then 1 else 2 end, coalesce(r.decided_at, r.asked_at) desc nulls last, u.id desc
		limit $1`, login.MaxApplicants)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, readApplicant)
}

// Decide changes the request and the role together. No login can read the old role before it and put it back in the copy of
// the accounts after it, because it keeps logins waiting.
func (s *Store) Decide(ctx context.Context, user int64, seen int, d login.Decision) (a login.Applicant, changed bool, err error) {
	ctx, cancel := patient(ctx)
	defer cancel()
	s.accounts.roles.Lock()
	defer s.accounts.roles.Unlock()
	role, sent := login.Player, false
	err = pgx.BeginFunc(ctx, s.desk, func(tx pgx.Tx) error {
		var next login.Status
		batch := &pgx.Batch{}
		batch.Queue(oneAtATime)
		batch.Queue(applicants+` where u.id = $1`, user).QueryRow(func(row pgx.Row) (err error) {
			a, role, err = scanApplicant(row)
			return err
		})
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return err
		}
		if next, changed, err = d.On(role, a.Request, seen); err != nil {
			return err
		}
		a = login.AsApplicant(a)
		if !changed {
			return nil
		}
		if role = login.Player; next == login.Approved {
			role = login.Host
		}
		batch = &pgx.Batch{}
		batch.Queue(`update kuis.users set role = $2 where id = $1`, user, role)
		batch.Queue(`
			insert into kuis.host_requests as r (user_id, name, institution, status, decided_at) values ($1, $2, $3, $4, now())
			on conflict (user_id) do update set status = excluded.status, decided_at = excluded.decided_at, version = r.version + 1
			returning `+asked, user, a.Name, a.Institution, next,
		).QueryRow(func(row pgx.Row) error { return row.Scan(requestInto(&a.Request)...) })
		sent = true
		return tx.SendBatch(ctx, batch).Close()
	})
	if errors.Is(err, pgx.ErrNoRows) {
		err = login.ErrNoApplicant
	}
	if err != nil {
		if sent { // before that, nothing can have changed
			s.unsureRole(user, d)
		}
		return login.Applicant{}, false, err
	}
	s.accounts.setRole(user, role)
	return a, changed, nil
}

// unsureRole is for a decision that was sent without an answer from the database, which may have stored it all the same. When the role cannot be read
// either, somebody who was losing access has none, until the admin tries again or the account logs in.
func (s *Store) unsureRole(user int64, d login.Decision) {
	ctx, cancel := context.WithTimeout(s.ctx, deskTimeout)
	defer cancel()
	role := login.Player
	batch := &pgx.Batch{}
	batch.Queue(oneAtATime) // the decision may still be on its way into the database
	batch.Queue(`select role from kuis.users where id = $1`, user).QueryRow(func(row pgx.Row) error { return row.Scan(&role) })
	if err := s.desk.SendBatch(ctx, batch).Close(); err != nil {
		if d != login.Revoke {
			return
		}
		role = login.Player
	}
	s.accounts.setRole(user, role)
}

// setRole changes the copy. An account without a session is not in it, and gets its role when it logs in.
func (a *accounts) setRole(user int64, role login.Role) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if u, ok := a.users[user]; ok {
		u.Role = role
		a.users[user] = u
	}
}

func (s *Store) RequestsOpen(ctx context.Context) (open bool, err error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	err = s.desk.QueryRow(ctx, `select requests_open from kuis.site`).Scan(&open)
	return open, err
}

// OpenRequests waits for a request that is being stored, so none comes in after the admin heard that it is closed.
func (s *Store) OpenRequests(ctx context.Context, open bool) error {
	ctx, cancel := patient(ctx)
	defer cancel()
	batch := &pgx.Batch{}
	batch.Queue(oneAtATime)
	batch.Queue(`update kuis.site set requests_open = $1`, open)
	return s.desk.SendBatch(ctx, batch).Close()
}
