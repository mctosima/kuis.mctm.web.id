package store

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"kuis/internal/login"
)

func newUser(t *testing.T, s *Store, name string) (login.User, []byte) {
	t.Helper()
	sub := fmt.Sprint(t.Name(), name, time.Now().UnixNano())
	u, err := s.SignIn(t.Context(), login.Profile{Sub: sub, Email: name + "@example.com", Name: name}, []byte(sub), time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	return u, []byte(sub)
}

func TestHostRequests(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	ctx := t.Context()
	reset := func() {
		if _, err := db.Exec(ctx, `delete from kuis.host_requests`); err != nil {
			t.Fatal(err)
		}
		if err := s.OpenRequests(ctx, false); err != nil {
			t.Fatal(err)
		}
	}
	reset()
	defer reset()
	ani, session := newUser(t, s, "ani")
	ask := func(u login.User, want error) login.Request {
		t.Helper()
		r, err := s.Ask(ctx, u.ID, "Ani L", "SMA 1")
		if !errors.Is(err, want) {
			t.Errorf("ask: %v, want %v", err, want)
		}
		return r
	}
	decide := func(u login.User, d login.Decision, want login.Status, changed bool) {
		t.Helper()
		now, err := s.HostRequest(ctx, u.ID)
		if err != nil {
			t.Fatal(err)
		}
		a, did, err := s.Decide(ctx, u.ID, now.Version, d)
		if changed {
			now.Version++
		}
		if a.Version != now.Version {
			t.Errorf("%s: version %d, want %d", d, a.Version, now.Version)
		}
		if err != nil || a.Status != want || did != changed || a.User != u.ID || a.Email != u.Email || a.DecidedAt == nil {
			t.Errorf("%s: %+v, %v, %v", d, a, did, err)
		}
	}
	role := func(want login.Role) {
		t.Helper()
		if u, err := s.Session(ctx, session); err != nil || u.Role != want {
			t.Errorf("the session has role %s, %v; want %s", u.Role, err, want)
		}
		if got := one[login.Role](t, db, `select role from kuis.users where id = $1`, ani.ID); got != want {
			t.Errorf("the database has role %s, want %s", got, want)
		}
	}

	if r, err := s.HostRequest(ctx, ani.ID); err != nil || r != (login.Request{}) {
		t.Errorf("before asking: %+v, %v", r, err)
	}
	ask(ani, login.ErrClosed)
	if err := s.OpenRequests(ctx, true); err != nil {
		t.Fatal(err)
	}
	if open, err := s.RequestsOpen(ctx); err != nil || !open {
		t.Errorf("open: %v, %v", open, err)
	}
	if r := ask(ani, nil); r.Status != login.Waiting || r.Name != "Ani L" || r.AskedAt == nil || r.DecidedAt != nil {
		t.Errorf("asked: %+v", r)
	}
	ask(ani, login.ErrWaiting)
	ask(login.User{ID: -1}, login.ErrNoApplicant)

	decide(ani, login.Refuse, login.Refused, true)
	role(login.Player)
	if r := ask(ani, login.ErrTooSoon); r.AskAgain() == nil {
		t.Error("the account is not told when it can ask again")
	}
	if _, err := db.Exec(ctx, `update kuis.host_requests set decided_at = now() - interval '7 days' where user_id = $1`, ani.ID); err != nil {
		t.Fatal(err)
	}
	ask(ani, nil)
	decide(ani, login.Approve, login.Approved, true)
	decide(ani, login.Approve, login.Approved, false)
	role(login.Host)
	ask(ani, login.ErrIsHost)
	if _, _, err := s.Decide(ctx, ani.ID, 4, login.Refuse); !errors.Is(err, login.ErrDecision) {
		t.Errorf("refusing a host: %v", err)
	}
	decide(ani, login.Revoke, login.Revoked, true)
	role(login.Player)
	if _, _, err := s.Decide(ctx, ani.ID, 1, login.Approve); !errors.Is(err, login.ErrDecision) {
		t.Errorf("a decision about an old version: %v", err)
	}
	role(login.Player)
	if _, _, err := s.Decide(ctx, -1, 0, login.Approve); !errors.Is(err, login.ErrNoApplicant) {
		t.Errorf("an unknown account: %v", err)
	}

	// A host whose role was given by hand is in the list too, and can lose it.
	byHand, _ := newUser(t, s, "tangan")
	if _, err := db.Exec(ctx, `update kuis.users set role = 'host' where id = $1`, byHand.ID); err != nil {
		t.Fatal(err)
	}
	waits, _ := newUser(t, s, "tunggu")
	ask(waits, nil)
	list, err := s.Applicants(ctx)
	if err != nil {
		t.Fatal(err)
	}
	at := func(u login.User) int {
		return slices.IndexFunc(list, func(a login.Applicant) bool { return a.User == u.ID })
	}
	if w, h, r := at(waits), at(byHand), at(ani); w != 0 || h < w || r < h {
		t.Fatalf("order: waiting %d, host %d, revoked %d", w, h, r)
	}
	if a := list[at(byHand)]; a.Status != login.Approved || a.Name != "tangan" {
		t.Errorf("a host who never asked: %+v", a)
	}
	decide(byHand, login.Revoke, login.Revoked, true)
}

func TestLastPlaceGoesToOne(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	ctx := t.Context()
	clear := func() {
		if _, err := db.Exec(ctx, `delete from kuis.host_requests`); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, `delete from kuis.users where google_sub like 'filler %'`); err != nil {
			t.Fatal(err)
		}
	}
	clear()
	defer clear()
	if _, err := db.Exec(ctx, `
		with u as (insert into kuis.users (google_sub, email, name) select 'filler ' || n, 'x', 'x' from generate_series(2, $1::int) n returning id)
		insert into kuis.host_requests (user_id, name, institution) select id, 'x', 'x' from u`, login.MaxWaiting); err != nil {
		t.Fatal(err)
	}
	if err := s.OpenRequests(ctx, true); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.OpenRequests(ctx, false) }()
	var work sync.WaitGroup
	results := make(chan error, 6)
	for i := range cap(results) {
		u, _ := newUser(t, s, fmt.Sprint("rebut", i))
		work.Go(func() {
			_, err := s.Ask(ctx, u.ID, "x", "x")
			results <- err
		})
	}
	work.Wait()
	close(results)
	in := 0
	for err := range results {
		if err == nil {
			in++
		} else if !errors.Is(err, login.ErrFull) {
			t.Error(err)
		}
	}
	if in != 1 {
		t.Errorf("%d got the last place", in)
	}
}

// Somebody who logs in at the moment that the admin decides must not keep the old role until the next restart. So a decision
// waits for a login that has read the role from the database but has not put it in the copy yet.
func TestDecidingDuringALogin(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	ctx := t.Context()
	u, session := newUser(t, s, "bareng")
	if _, err := db.Exec(ctx, `insert into kuis.host_requests (user_id, name, institution) values ($1, 'x', 'x')`, u.ID); err != nil {
		t.Fatal(err)
	}
	defer func() {
		_, _ = db.Exec(context.Background(), `delete from kuis.host_requests where user_id = $1`, u.ID)
	}()
	const role = `select role from kuis.users where id = $1`

	s.accounts.mu.Lock() // the login gets as far as the copy, and waits there
	var work sync.WaitGroup
	work.Go(func() {
		sub := string(session)
		if _, err := s.SignIn(ctx, login.Profile{Sub: sub, Email: "b@example.com", Name: "B"}, []byte(sub+"2"), time.Minute); err != nil {
			t.Error(err)
		}
	})
	for one[int](t, db, `select count(*) from kuis.sessions where user_id = $1`, u.ID) < 2 {
		time.Sleep(5 * time.Millisecond)
	}
	work.Go(func() {
		if _, _, err := s.Decide(ctx, u.ID, 1, login.Approve); err != nil {
			t.Error(err)
		}
	})
	time.Sleep(300 * time.Millisecond)
	if got := one[login.Role](t, db, role, u.ID); got != login.Player {
		t.Error("the decision did not wait for the login")
	}
	s.accounts.mu.Unlock()
	work.Wait()
	if got, err := s.Session(ctx, session); err != nil || got.Role != login.Host || one[login.Role](t, db, role, u.ID) != login.Host {
		t.Errorf("afterwards: %+v, %v", got, err)
	}
}

// Without an answer from the database, the server does not know whether a decision was stored.
func TestDecidingWithoutAnAnswer(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	ctx := t.Context()
	u, session := newUser(t, s, "putus")
	role := func(want login.Role) {
		t.Helper()
		if got, err := s.Session(ctx, session); err != nil || got.Role != want {
			t.Errorf("role %s, %v; want %s", got.Role, err, want)
		}
	}
	if _, err := db.Exec(ctx, `update kuis.users set role = 'host' where id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}
	s.unsureRole(u.ID, login.Approve) // it was stored, and the database can be reached again
	role(login.Host)

	// The server gave up while the database was still storing it.
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, oneAtATime); err != nil {
		t.Fatal(err)
	}
	s.accounts.setRole(u.ID, login.Player) // an approval, so that the role can only come from the database
	checked, done := signal()
	go func() { s.unsureRole(u.ID, login.Approve); done() }()
	waitsForLock(t, db)
	role(login.Player)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	arrives(t, checked, "the role")
	role(login.Host)

	// Somebody else keeps the lock until the decision gives up. It was never sent, so nobody loses access.
	tx, err = db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, oneAtATime); err != nil {
		t.Fatal(err)
	}
	decided, done := signal()
	go func() {
		if _, _, err := s.Decide(ctx, u.ID, 0, login.Revoke); err == nil {
			t.Error("no error")
		}
		done()
	}()
	waitsForLock(t, db)
	if _, err := db.Exec(ctx, `select pg_cancel_backend(pid) `+waiting); err != nil {
		t.Fatal(err)
	}
	arrives(t, decided, "the decision")
	role(login.Host)
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}

	s.desk.Close()
	s.unsureRole(u.ID, login.Approve)
	role(login.Host) // nobody loses access because of an approval
	s.unsureRole(u.ID, login.Revoke)
	role(login.Player)
}

// waiting finds what waits for a lock of this kind in the database of the tests, and not in another one on the same server.
const waiting = `from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())`

// waitsForLock returns once something waits for the lock that the test holds.
func waitsForLock(t *testing.T, db *pgxpool.Pool) {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); !one[bool](t, db, `select exists (select `+waiting+`)`); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("nothing waits for the lock")
		}
	}
}

// After the admin heard that it is closed, no request may come in.
func TestClosingWaitsForARequest(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(t.Context(), oneAtATime); err != nil { // as a request that is being stored
		t.Fatal(err)
	}
	closed, done := signal()
	go func() {
		if err := s.OpenRequests(context.Background(), false); err != nil {
			t.Error(err)
		}
		done()
	}()
	select {
	case <-closed:
		t.Error("closing did not wait")
	case <-time.After(300 * time.Millisecond):
	}
	if err := tx.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
	arrives(t, closed, "closing")
}
