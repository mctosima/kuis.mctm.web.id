package store

import (
	"errors"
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

	// The limited role must not be able to make anyone a host.
	if _, err := s.pool.Exec(ctx, `update kuis.users set role = 'host' where id = $1`, u.ID); err == nil {
		t.Error("kuis_server can change roles")
	}
	if _, err := db.Exec(ctx, `update kuis.users set role = 'host' where id = $1`, u.ID); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Session(ctx, second); err != nil || !got.MayHost() {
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
}
