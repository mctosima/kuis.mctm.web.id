package store

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"kuis/internal/game"
	"kuis/internal/library"
)

// Two hosts, and the computer without login, each play a game. Nobody gets one of another, or one that still runs.
func TestReportsBelongToTheirHost(t *testing.T) {
	s, db := testStore(t)
	user := func(sub string) int64 {
		return one[int64](t, db, `insert into kuis.users (google_sub, email, name) values ($1, $1, $1) returning id`, sub)
	}
	host, other := user("reports-a"), user("reports-b")
	t.Cleanup(func() {
		_, _ = db.Exec(context.Background(), `delete from kuis.games where title like 'Laporan uji %'`)
		_, _ = db.Exec(context.Background(), `delete from kuis.users where google_sub in ('reports-a', 'reports-b')`)
	})
	hub := game.NewHub(game.DefaultLimits, s)
	type played struct {
		id    int64
		quiz  int64
		token string
		press func(string)
	}
	open := func(host int64, title string) played {
		t.Helper()
		quiz, err := game.ParseQuiz([]byte(fmt.Sprintf(`{"title":"Laporan uji %s","settings":{"warmup.enabled":false,"join.student_id":"required","join.student_id_label":"NIM"},"questions":[
			{"type":"multiple_choice","text":"Satu","options":["a","b","c"],"correct":2},{"type":"true_false","text":"Dua","options":["Benar","Salah"],"correct":1}]}`, title)))
		if err != nil {
			t.Fatal(err)
		}
		if quiz.ID, err = s.AddQuiz(t.Context(), host, quiz); err != nil {
			t.Fatal(err)
		}
		code, token, err := hub.Create(t.Context(), quiz, host)
		if err != nil {
			t.Fatal(err)
		}
		screen := &browser{}
		ses, err := hub.Host(game.Message{Code: code, Token: token}, host, screen)
		if err != nil {
			t.Fatal(err)
		}
		press := func(kind string) { hub.Handle(ses, game.Message{Type: kind, PhaseID: screen.state().PhaseID}) }
		number, level := "00123", 2
		ani, err := hub.Join(game.Message{Code: code, Name: "Ani", StudentID: &number}, &browser{})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := hub.Join(game.Message{Code: code, Name: "Budi", StudentID: &number}, &browser{}); err != nil {
			t.Fatal(err)
		}
		press("start")
		hub.Handle(ani, game.Message{Type: "answer", PhaseID: screen.state().PhaseID, Option: 1, Level: &level})
		press("close")
		press("reveal")
		return played{one[int64](t, db, `select id from kuis.games where code = $1 and title = $2`, code, quiz.Title), quiz.ID, token, press}
	}
	mine, theirs, local, running := open(host, "satu"), open(other, "dua"), open(0, "tiga"), open(host, "berjalan")
	for _, g := range []played{mine, theirs, local} {
		g.press("end")
	}
	// Closed as a waiting room, so there is nothing to report.
	empty := one[int64](t, db, `insert into kuis.games (code, host_token_hash, title, settings, items, phase, finished_at, host_id)
		values ('1', '', 'Laporan uji kosong', '{}', '[]', 'finished', now(), $1) returning id`, host)
	closeStore(t, s) // everything is written
	s, _ = testStore(t)
	defer closeStore(t, s)

	// The reports must not need the quizzes. Not while the queue still writes to these games: PostgreSQL may then refuse the deletion as a deadlock.
	for owner, g := range map[int64]played{host: mine, other: theirs, 0: local} {
		if err := s.DeleteQuiz(t.Context(), owner, g.quiz); err != nil {
			t.Fatal(err)
		}
	}
	for _, c := range []struct {
		host int64
		own  played
	}{{host, mine}, {other, theirs}, {0, local}} {
		list, err := s.FinishedGames(t.Context(), c.host, 0, 50)
		if err != nil || len(list) == 0 || list[0].ID != c.own.id || list[0].Players != 2 || time.Since(list[0].OpenedAt) > time.Minute || c.host != 0 && len(list) != 1 {
			t.Errorf("host %d lists %+v, %v", c.host, list, err)
		}
		for _, id := range []int64{mine.id, theirs.id, local.id, running.id, empty, 1 << 40} {
			g, err := s.FinishedGame(t.Context(), c.host, id)
			allowed := id == c.own.id || id == empty && c.host == host
			if allowed != (err == nil) || !allowed && (!errors.Is(err, library.ErrNoReport) || g.ID != 0 || g.Players != nil) {
				t.Errorf("host %d gets game %d: %+v, %v", c.host, id, g, err)
			}
		}
	}

	saved, err := s.FinishedGame(t.Context(), host, mine.id)
	if err != nil {
		t.Fatal(err)
	}
	r, err := game.NewReport(saved)
	if err != nil || r.Title != "Laporan uji satu" || r.IDLabel != "NIM" || len(r.Players) != 2 || len(r.Questions) != 1 {
		t.Fatalf("%+v, %v", r, err)
	}
	ani, budi := r.Players[0], r.Players[1]
	if ani.Name != "Ani" { // they joined at the same moment
		ani, budi = budi, ani
	}
	if ani.Name != "Ani" || ani.StudentID != "00123" || ani.Correct != 1 || ani.Points != 1000 || budi.StudentID != "00123" || budi.Blank != 1 {
		t.Errorf("players %+v", r.Players)
	}
	if score := one[int](t, db, `select score from kuis.players where game_id = $1 and name = 'Ani'`, mine.id); score != ani.Points {
		t.Errorf("stored score %d, report %d", score, ani.Points)
	}
	// What a restart reads for running games never has the number.
	games, err := s.LoadGames(t.Context(), time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	for _, g := range games {
		for _, p := range g.Players {
			if p.StudentID != "" {
				t.Errorf("game %d was loaded with an ID number", g.ID)
			}
		}
	}
}

func TestReportsComeInPages(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	host := one[int64](t, db, `insert into kuis.users (google_sub, email, name) values ('reports-c', 'c', 'c') returning id`)
	t.Cleanup(func() {
		_, _ = db.Exec(context.Background(), `delete from kuis.games where host_id = $1`, host)
		_, _ = db.Exec(context.Background(), `delete from kuis.users where id = $1`, host)
	})
	if _, err := db.Exec(t.Context(), `insert into kuis.games (code, host_token_hash, title, settings, items, phase, progress, finished_at, host_id)
		select n::text, '', 'Ke-' || n, '{}', '[]', 'finished', '[{"revealed":true,"rounds":[{"limit_ms":0,"elapsed_ms":1}]}]', now(), $1 from generate_series(1, 5) n`, host); err != nil {
		t.Fatal(err)
	}
	var titles []string
	before := int64(0)
	for range 4 {
		list, err := s.FinishedGames(t.Context(), host, before, 2)
		if err != nil {
			t.Fatal(err)
		}
		for _, g := range list {
			titles, before = append(titles, g.Title), g.ID
		}
	}
	if got := fmt.Sprint(titles); got != "[Ke-5 Ke-4 Ke-3 Ke-2 Ke-1]" {
		t.Errorf("pages: %s", got)
	}
}
