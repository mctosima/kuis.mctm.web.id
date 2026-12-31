package store

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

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
	r, err := game.NewReport(saved, "")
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

// finishedGame has two players who are stored, and returns the game while it still runs.
func finishedGame(t *testing.T, s *Store, db *pgxpool.Pool, host string) (id, owner int64) {
	t.Helper()
	id = newGame(t, s)
	owner = one[int64](t, db, `insert into kuis.users (google_sub, email, name) values ($1, $1, $1) returning id`, host)
	t.Cleanup(func() {
		_, _ = db.Exec(context.Background(), `delete from kuis.games where id = $1`, id)
		_, _ = db.Exec(context.Background(), `delete from kuis.users where id = $1`, owner)
	})
	if _, err := db.Exec(t.Context(), `update kuis.games set host_id = $2 where id = $1`, id, owner); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"slow", "fast"} {
		joined, done := signal()
		s.AddPlayer(id, game.PlayerRecord{ID: p, TokenHash: []byte("t"), Name: p})
		s.AddAnswer(id, game.AnswerRecord{PlayerID: p}, done)
		arrives(t, joined, p)
	}
	return id, owner
}

var ended = game.ProgressRecord{Phase: "finished", Finished: true, Items: []game.ItemProgress{{Revealed: true, Rounds: []game.RoundProgress{{}, {}}}}}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("%s: not in time", what)
		}
	}
}

// The end of a game is stored on another connection than the answers, so it can be first.
func TestReportWaitsForSlowAnswers(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	id, host := finishedGame(t, s, db, "reports-slow")

	// One player's row is locked, and another one's cannot be added yet.
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `select 1 from kuis.players where game_id = $1 and id = 'slow' for update`, id); err != nil {
		t.Fatal(err)
	}
	late, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer late.Rollback(context.Background())
	if _, err := late.Exec(t.Context(), `insert into kuis.players (game_id, id, token_hash, name) values ($1, 'late', '', 'late')`, id); err != nil {
		t.Fatal(err)
	}
	s.AddPlayer(id, game.PlayerRecord{ID: "late", TokenHash: []byte("t"), Name: "late"})
	for _, p := range []string{"slow", "fast", "late"} {
		s.AddAnswer(id, game.AnswerRecord{PlayerID: p, Round: 1}, func() {})
		s.SetScore(id, p, 100)
	}
	if _, err := s.FinishedGame(t.Context(), host, id); !errors.Is(err, library.ErrNoReport) {
		t.Errorf("a running game: %v", err)
	}
	s.SetProgress(id, ended)
	eventually(t, "the end and the fast player", func() bool {
		return one[bool](t, db, `select finished_at is not null and (select score is not null from kuis.players where game_id = $1 and id = 'fast') from kuis.games where id = $1`, id)
	})

	saving := func(when string) {
		t.Helper()
		if g, err := s.FinishedGame(t.Context(), host, id); !errors.Is(err, library.ErrReportSaving) || g.Players != nil {
			t.Errorf("%s: %+v, %v", when, g, err)
		}
		if _, err := s.FinishedGame(t.Context(), host+1, id); !errors.Is(err, library.ErrNoReport) {
			t.Errorf("%s, another host: %v", when, err)
		}
	}
	saving("two players are not stored")
	if list, err := s.FinishedGames(t.Context(), host, 0, 50); err != nil || len(list) != 1 {
		t.Errorf("the list has %+v, %v", list, err)
	}

	// A write that never succeeds must not keep the report away, but the report says so.
	end := func(ago string) {
		t.Helper()
		if _, err := db.Exec(t.Context(), `update kuis.games set finished_at = now() - $2::interval where id = $1`, id, ago); err != nil {
			t.Fatal(err)
		}
	}
	end("2 minutes")
	if g, err := s.FinishedGame(t.Context(), host, id); err != nil || !g.Incomplete || len(g.Players) != 2 || len(g.Answers) != 3 {
		t.Errorf("after the limit: %+v, %v", g, err)
	}
	end("0 seconds")

	// Now everybody who has a row also has a score, and only the queue knows that somebody is missing.
	tx.Rollback(t.Context())
	eventually(t, "the slow player", func() bool {
		return one[bool](t, db, `select score is not null from kuis.players where game_id = $1 and id = 'slow'`, id)
	})
	saving("one player has no row")
	// Past the limit, everybody with a row has a score, so only the queue makes the report incomplete.
	end("2 minutes")
	if g, err := s.FinishedGame(t.Context(), host, id); err != nil || !g.Incomplete || len(g.Players) != 2 {
		t.Errorf("after the limit, with every score stored: %+v, %v", g, err)
	}
	end("0 seconds")
	late.Rollback(t.Context())
	eventually(t, "the report", func() bool {
		g, err := s.FinishedGame(t.Context(), host, id)
		if err != nil && !errors.Is(err, library.ErrReportSaving) {
			t.Fatal(err)
		}
		if err == nil && (g.Incomplete || len(g.Players) != 3 || len(g.Answers) != 5) {
			t.Fatalf("the report came too early: %+v", g)
		}
		return err == nil
	})

	// Removing somebody afterwards does not make it wait or look incomplete.
	s.RemovePlayer(id, "slow")
	eventually(t, "the removal", func() bool {
		g, err := s.FinishedGame(t.Context(), host, id)
		return err == nil && !g.Incomplete && len(g.Players) == 2
	})
}

// The server stopped while the last writes were waiting. Nothing will come anymore, so the report opens, and says so.
func TestReportAfterLostWrites(t *testing.T) {
	s, db := testStore(t)
	id, host := finishedGame(t, s, db, "reports-lost")
	s.SetScore(id, "fast", 100)
	s.SetProgress(id, ended)
	closeStore(t, s)
	s, _ = testStore(t)
	defer closeStore(t, s)
	if g, err := s.FinishedGame(t.Context(), host, id); err != nil || !g.Incomplete || len(g.Players) != 2 {
		t.Errorf("%+v, %v", g, err)
	}
}

// The database refuses an answer for good. The score after it must not make the report look complete.
func TestReportAfterARefusedAnswer(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	id, host := finishedGame(t, s, db, "reports-refused")
	if _, err := db.Exec(t.Context(), `alter table kuis.answers add constraint uji check (item <> 77) not valid`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec(context.Background(), `alter table kuis.answers drop constraint uji`) })
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "slow", Item: 77}, func() { t.Error("confirmed") })
	eventually(t, "giving up", func() bool { return !s.saving(id) })
	for _, p := range []string{"slow", "fast"} {
		s.SetScore(id, p, 100)
	}
	s.SetProgress(id, ended)
	eventually(t, "the report", func() bool {
		g, err := s.FinishedGame(t.Context(), host, id)
		if err == nil && !g.Incomplete {
			t.Fatal("it looks complete")
		}
		return err == nil
	})
	if got := one[string](t, db, `select string_agg(id || '=' || coalesce(score::text, 'null'), ' ' order by id) from kuis.players where game_id = $1`, id); got != "fast=100 slow=null" {
		t.Errorf("scores: %s", got)
	}
}

// The same, when the refused answer, a good one and the score leave the queue together, and are then tried one by one.
func TestReportAfterARefusedAnswerInOneGroup(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	id, host := finishedGame(t, s, db, "reports-refused-group")
	if _, err := db.Exec(t.Context(), `alter table kuis.answers add constraint uji check (item <> 77) not valid`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = db.Exec(context.Background(), `alter table kuis.answers drop constraint uji`) })
	idle := func() bool { return !s.saving(id) }
	eventually(t, "the players", idle) // together must not queue a lane that a writer still has
	saved, done := signal()
	together(s, func(plan *Store) {
		plan.AddAnswer(id, game.AnswerRecord{PlayerID: "slow", Item: 77}, func() { t.Error("confirmed") })
		plan.AddAnswer(id, game.AnswerRecord{PlayerID: "slow", Item: 1}, done)
		plan.SetScore(id, "slow", 100)
	})
	arrives(t, saved, "the good answer")
	eventually(t, "the rest of the group", idle)
	s.SetScore(id, "fast", 100)
	s.SetProgress(id, ended)
	eventually(t, "the report", func() bool {
		g, err := s.FinishedGame(t.Context(), host, id)
		if err == nil && !g.Incomplete {
			t.Error("it looks complete")
		}
		return err == nil
	})
	if n := one[int](t, db, `select count(*) from kuis.answers where game_id = $1 and player_id = 'slow' and item = 1`, id); n != 1 {
		t.Errorf("%d good answers stored", n)
	}
	if got := one[string](t, db, `select string_agg(id || '=' || coalesce(score::text, 'null'), ' ' order by id) from kuis.players where game_id = $1`, id); got != "fast=100 slow=null" {
		t.Errorf("scores: %s", got)
	}
}
