package store

import (
	"context"
	"errors"
	"slices"
	"sync"
	"testing"
	"time"

	"kuis/internal/game"
	"kuis/internal/login"
	"kuis/internal/settings"
)

func TestAccounts(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	ctx := t.Context()
	sub := t.Name() + time.Now().String()
	first, second, ended := []byte(sub+"1"), []byte(sub+"2"), []byte(sub+"3")

	u, err := s.SignIn(ctx, login.Profile{Sub: sub, Email: "a@example.com", Name: "Ani"}, first, time.Hour)
	if err != nil || u.ID == 0 || u.Role != login.Player {
		t.Fatalf("first login: %+v, %v", u, err)
	}
	// The same Google account with a new address is the same user.
	again, err := s.SignIn(ctx, login.Profile{Sub: sub, Email: "b@example.com", Name: "Ani B"}, second, time.Hour)
	if err != nil || again.ID != u.ID || again.Email != "b@example.com" {
		t.Fatalf("second login: %+v, %v", again, err)
	}
	if got, err := s.Session(ctx, first); err != nil || got != again {
		t.Errorf("session: %+v, %v", got, err)
	}
	if err := s.SignOut(ctx, first); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Session(ctx, first); !errors.Is(err, login.ErrNoSession) {
		t.Errorf("after logging out: %v", err)
	}
	if _, err := s.Session(ctx, second); err != nil {
		t.Errorf("logging out ended another session: %v", err)
	}
	if _, err := s.SignIn(ctx, login.Profile{Sub: sub, Email: "b@example.com", Name: "Ani"}, ended, -time.Second); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Session(ctx, ended); !errors.Is(err, login.ErrNoSession) {
		t.Errorf("an old session: %v", err)
	}

	// Nobody becomes an admin in the database, and an account never becomes that of somebody else.
	for _, change := range []string{`role = 'admin'`, `google_sub = 'other'`} {
		if _, err := s.pool.Exec(ctx, `update kuis.users set `+change+` where id = $1`, u.ID); err == nil {
			t.Errorf("kuis_server can set %s", change)
		}
	}
	if _, err := db.Exec(ctx, `update kuis.users set role = 'host' where id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}
	if got, err := s.SignIn(ctx, login.Profile{Sub: sub, Email: "b@example.com", Name: "Ani"}, []byte(sub+"4"), time.Hour); err != nil || !got.MayHost() {
		t.Errorf("a host: %+v, %v", got, err)
	}

	rules, err := settings.Resolve()
	if err != nil {
		t.Fatal(err)
	}
	id, err := s.CreateGame(ctx, game.GameRecord{Quiz: game.Quiz{Source: "test.json", Title: "Uji"}, Host: u.ID, Code: "1", HostTokenHash: []byte("h"), Rules: rules})
	if err != nil {
		t.Fatal(err)
	}
	if host := one[int64](t, db, `select host_id from kuis.games where id = $1`, id); host != u.ID {
		t.Errorf("host %d, want %d", host, u.ID)
	}
	// After a restart, a game still belongs to the account that opened it.
	owner := func(want int64) {
		t.Helper()
		games, err := s.LoadGames(ctx, time.Now())
		at := slices.IndexFunc(games, func(g game.SavedGame) bool { return g.ID == id })
		if err != nil || at < 0 || games[at].Host != want {
			t.Errorf("loaded game at %d, %v; want host %d", at, err, want)
		}
	}
	owner(u.ID)
	if _, err := db.Exec(ctx, `update kuis.games set host_id = null where id = $1`, id); err != nil {
		t.Fatal(err)
	}
	owner(0)
}

// Session checks come from anyone on the internet, so they must not need the database.
func TestSessionChecksDoNotUseTheDatabase(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `lock table kuis.sessions, kuis.users`); err != nil {
		t.Fatal(err)
	}
	quick, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	if _, err := s.Session(quick, []byte("made up")); !errors.Is(err, login.ErrNoSession) {
		t.Errorf("made-up session: %v", err)
	}
	if err := s.SignOut(quick, []byte("made up")); err != nil || quick.Err() != nil {
		t.Errorf("made-up session on logging out: %v", err)
	}
}

func TestSessionsSurviveARestart(t *testing.T) {
	s, _ := testStore(t)
	name := t.Name() + time.Now().String()
	stays, left := []byte(name+"1"), []byte(name+"2")
	p := login.Profile{Sub: name, Email: "a@example.com", Name: "Ani"}
	// A browser that leaves too early must not break logging in or out.
	gone, cancel := context.WithCancel(t.Context())
	cancel()
	u, err := s.SignIn(gone, p, stays, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.SignIn(t.Context(), p, left, time.Hour); err != nil {
		t.Fatal(err)
	}
	if err := s.SignOut(gone, left); err != nil {
		t.Fatal(err)
	}
	closeStore(t, s)

	s, _ = testStore(t)
	defer closeStore(t, s)
	if got, err := s.Session(t.Context(), stays); err != nil || got != u {
		t.Errorf("after a restart: %+v, %v", got, err)
	}
	if _, err := s.Session(t.Context(), left); !errors.Is(err, login.ErrNoSession) {
		t.Errorf("a closed session came back: %v", err)
	}
}

func TestLoginsDoNotHoldUpAnswers(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	id := newGame(t, s)
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `lock table kuis.sessions`); err != nil {
		t.Fatal(err)
	}
	var logins sync.WaitGroup
	defer logins.Wait()
	for i := range 20 {
		logins.Go(func() {
			_, _ = s.SignIn(t.Context(), login.Profile{Sub: "busy", Email: "a@example.com", Name: "Ani"}, []byte{byte(i)}, time.Second)
		})
	}
	time.Sleep(200 * time.Millisecond) // let them take what they can get
	s.AddPlayer(id, game.PlayerRecord{ID: "a", TokenHash: []byte("t"), Name: "Ani"})
	saved, done := signal()
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "a"}, done)
	select {
	case <-saved:
	case <-time.After(2 * time.Second):
		t.Error("the answer waited for logins")
	}
	if err := tx.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}
}
