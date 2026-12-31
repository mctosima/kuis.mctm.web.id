package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"kuis/internal/game"
	"kuis/internal/settings"
)

// These tests need a database with the migrations applied, and use the same
// limited role as the real server. TEST_DB_ADMIN_URL is the owner of the tables.
func testStore(t *testing.T) (*Store, *pgxpool.Pool) {
	address, owner := os.Getenv("TEST_DB_URL"), os.Getenv("TEST_DB_ADMIN_URL")
	if address == "" || owner == "" {
		t.Skip("TEST_DB_URL and TEST_DB_ADMIN_URL are not set")
	}
	admin, err := pgxpool.New(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(admin.Close)
	s, err := Open(t.Context(), address, "")
	if err != nil {
		t.Fatal(err)
	}
	return s, admin
}

func newGame(t *testing.T, s *Store) int64 {
	t.Helper()
	rules, err := settings.Resolve()
	if err != nil {
		t.Fatal(err)
	}
	q := settings.Question{Type: "true_false", Text: "Uji", Options: []string{"Benar", "Salah"}, Correct: 1}
	id, err := s.CreateGame(t.Context(), game.GameRecord{
		Quiz: game.Quiz{Source: "test.json", Title: "Uji", Questions: []settings.Question{q, q}},
		Code: "123456", HostTokenHash: []byte("h"), Rules: rules,
		Items: []game.ItemRecord{{Question: q, Order: []int{0, 1}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func one[T any](t *testing.T, db *pgxpool.Pool, sql string, args ...any) T {
	t.Helper()
	var v T
	if err := db.QueryRow(t.Context(), sql, args...).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func closeStore(t *testing.T, s *Store) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if left := s.Close(ctx); left != 0 {
		t.Errorf("%d writes lost", left)
	}
}

func signal() (chan struct{}, func()) {
	c := make(chan struct{})
	return c, func() { close(c) }
}

func arrives(t *testing.T, c chan struct{}, what string) {
	t.Helper()
	select {
	case <-c:
	case <-time.After(6 * time.Second):
		t.Fatalf("%s was not saved in time", what)
	}
}

func TestEverythingIsStored(t *testing.T) {
	s, db := testStore(t)
	id := newGame(t, s)
	newGame(t, s) // the same quiz file again must replace the quiz, not copy it
	if n := one[int](t, db, `select count(*) from kuis.questions join kuis.quizzes z on z.id = quiz_id where source = 'test.json'`); n != 2 {
		t.Errorf("%d questions stored, want 2", n)
	}
	var stored settings.Values
	if err := json.Unmarshal(one[[]byte](t, db, `select settings from kuis.games where id = $1`, id), &stored); err != nil {
		t.Fatal(err)
	}
	if _, err := settings.Resolve(stored); err != nil {
		t.Errorf("stored settings cannot be read back: %v", err)
	}

	s.AddPlayer(id, game.PlayerRecord{ID: "a", TokenHash: []byte("t"), Name: "Ani", StudentID: "00A-123"})
	s.AddPlayer(id, game.PlayerRecord{ID: "c", TokenHash: []byte("t"), Name: "Cici"})
	s.AddPlayer(id, game.PlayerRecord{ID: "b", TokenHash: []byte("t"), Name: "Budi"})
	level := 2
	saved, done := signal()
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "a", Level: &level, Took: 1500 * time.Millisecond, Points: 1000}, func() {
		if one[int](t, db, `select points from kuis.answers where game_id = $1 and player_id = 'a'`, id) != 1000 {
			t.Error("confirmed before it was stored")
		}
		done()
	})
	arrives(t, saved, "the answer")
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "b"}, func() {})
	s.RemovePlayer(id, "b")
	s.SetScore(id, "a", -50)
	s.SetProgress(id, game.ProgressRecord{Phase: "finished", Finished: true, Items: []game.ItemProgress{{Revealed: true}}})
	closeStore(t, s)

	if n := one[int](t, db, `select count(*) from kuis.answers where game_id = $1`, id); n != 1 {
		t.Errorf("%d answers, want 1: a removed player's answers go too", n)
	}
	if n := one[int](t, db, `select score from kuis.players where game_id = $1 and id = 'a'`, id); n != -50 {
		t.Errorf("score %d", n)
	}
	if got := one[string](t, db, `select string_agg(id || '=' || coalesce(student_id, 'null'), ' ' order by id) from kuis.players where game_id = $1`, id); got != "a=00A-123 c=null" {
		t.Errorf("ID numbers: %s", got)
	}
	if !one[bool](t, db, `select phase = 'finished' and finished_at is not null and (progress->0->>'revealed')::bool from kuis.games where id = $1`, id) {
		t.Error("progress was not stored")
	}
}

// browser is a phone or laptop that remembers the last thing it was told.
type browser struct {
	mu    sync.Mutex
	last  game.State
	token string
}

func (b *browser) Close(string) {}
func (b *browser) Send(v any) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch m := v.(type) {
	case game.State:
		b.last = m
	case map[string]string:
		b.token = m["token"]
	}
}

func (b *browser) state() game.State {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.last
}

func TestGameContinuesAfterRestart(t *testing.T) {
	s, db := testStore(t)
	quiz, err := game.ParseQuiz([]byte(`{"title":"Uji","settings":{"warmup.enabled":false,"speed_bonus.max":997,"time_limit":null},"questions":[
		{"type":"multiple_choice","text":"Satu","options":["a","b","c"],"correct":2,"settings":{"time_limit":40}},
		{"type":"true_false","text":"Dua","options":["Benar","Salah"],"correct":1}]}`))
	if err != nil {
		t.Fatal(err)
	}
	quiz.Source = "restart.json"
	hub := game.NewHub(game.DefaultLimits, s)
	code, token, err := hub.Create(t.Context(), quiz, 0)
	if err != nil {
		t.Fatal(err)
	}
	host, ani, budi := &browser{}, &browser{}, &browser{}
	var hostSes, aniSes, budiSes *game.Session
	attach := func(aniName, budiName string) {
		t.Helper()
		var errs [3]error
		hostSes, errs[0] = hub.Host(game.Message{Code: code, Token: token}, 0, host)
		aniSes, errs[1] = hub.Join(game.Message{Code: code, Name: aniName, Token: ani.token}, ani)
		budiSes, errs[2] = hub.Join(game.Message{Code: code, Name: budiName, Token: budi.token}, budi)
		if err := errors.Join(errs[:]...); err != nil {
			t.Fatal(err)
		}
	}
	press := func(kind string) { hub.Handle(hostSes, game.Message{Type: kind, PhaseID: host.state().PhaseID}) }
	restart := func() {
		t.Helper()
		closeStore(t, s)
		s, _ = testStore(t)
		hub = game.NewHub(game.DefaultLimits, s)
		if _, err := hub.Restore(t.Context()); err != nil {
			t.Fatal(err)
		}
		attach("", "")
	}
	level := 2
	answer := func(ses *game.Session, option int) {
		hub.Handle(ses, game.Message{Type: "answer", PhaseID: host.state().PhaseID, Option: option, Level: &level})
	}

	attach("Ani", "Budi")
	press("start")
	answer(aniSes, 1)
	restart()
	if p := host.state(); p.Phase != "paused" || len(p.Host.Players) != 2 || p.Question != nil {
		t.Fatalf("after the restart: %+v", p)
	}
	press("resume")
	if a := ani.state().Me.Answer; a == nil || !a.Locked || !a.Saved || a.Option != 1 || budi.state().Me.Answer != nil {
		t.Fatalf("answers after the restart: %+v, %+v", a, budi.state().Me.Answer)
	}
	if ms := host.state().RemainingMS; ms == nil || *ms < 39_000 {
		t.Errorf("%v ms left of 40 seconds", ms)
	}
	answer(budiSes, 0)
	press("close")
	press("reveal")
	total := ani.state().Me.Total
	if total < 1900 || budi.state().Me.Total != -800 {
		t.Errorf("totals %d and %d", total, budi.state().Me.Total)
	}
	restart()
	if got := ani.state().Me.Total; got != total {
		t.Errorf("total %d after the restart, was %d", got, total)
	}
	press("resume")
	press("next")
	press("end")
	restart() // the final screen is still there
	if p := host.state(); p.Phase != "finished" || len(p.Host.Podium) != 2 || p.Host.Podium[0].Total != total {
		t.Errorf("final screen: %+v", p.Host)
	}
	closeStore(t, s)
	s, _ = testStore(t)
	defer closeStore(t, s)
	for _, c := range []struct {
		after time.Time
		want  int
	}{{time.Now().Add(-time.Hour), 1}, {time.Now().Add(time.Hour), 0}} {
		games, err := s.LoadGames(t.Context(), c.after)
		if err != nil {
			t.Fatal(err)
		}
		n := 0
		for _, g := range games {
			if g.Code == code {
				n++
				if g.Idle < 0 || g.Idle > time.Minute {
					t.Errorf("idle for %v", g.Idle)
				}
			}
		}
		if n != c.want {
			t.Errorf("finished game loaded %d times, want %d", n, c.want)
		}
	}
	if n := one[int](t, db, `select count(*) from kuis.answers a join kuis.games g on g.id = game_id where code = $1`, code); n != 2 {
		t.Errorf("%d answers stored, want 2", n)
	}
}

func TestSlowQueryDoesNotDelayOthers(t *testing.T) {
	s, db := testStore(t)
	id := newGame(t, s)
	for _, p := range []string{"slow", "fast"} {
		joined, done := signal()
		s.AddPlayer(id, game.PlayerRecord{ID: p, TokenHash: []byte("t"), Name: p})
		s.AddAnswer(id, game.AnswerRecord{PlayerID: p}, done)
		arrives(t, joined, p)
	}
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `select 1 from kuis.players where game_id = $1 and id = 'slow' for update`, id); err != nil {
		t.Fatal(err)
	}
	slow, slowDone := signal()
	start := time.Now()
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "slow", Item: 1}, slowDone)
	if d := time.Since(start); d > 50*time.Millisecond {
		t.Errorf("the game waited %v for the database", d)
	}
	time.Sleep(200 * time.Millisecond) // a writer is now stuck on it
	for item := range 3 {
		fast, done := signal()
		s.AddAnswer(id, game.AnswerRecord{PlayerID: "fast", Item: item + 1}, done)
		arrives(t, fast, "another player's answer")
	}
	select {
	case <-slow:
		t.Fatal("the slow answer was not slow, so this test proves nothing")
	default:
	}
	tx.Rollback(t.Context())
	arrives(t, slow, "the slow answer")
	closeStore(t, s)
}

// together queues all writes of plan at once, so that one writer takes them as a group.
func together(s *Store, plan func(*Store)) {
	p := &Store{lanes: map[string][]write{}}
	p.changed = sync.NewCond(&p.mu)
	plan(p)
	s.mu.Lock()
	defer s.mu.Unlock()
	maps.Copy(s.lanes, p.lanes)
	s.ready = append(s.ready, p.ready...)
	s.changed.Signal()
}

// The same, when the slow write and the others left in one round trip.
func TestSlowWriteLeavesItsGroup(t *testing.T) {
	s, db := testStore(t)
	id := newGame(t, s)
	names := []string{"slow", "fast1", "fast2"}
	for _, p := range names {
		joined, done := signal()
		s.AddPlayer(id, game.PlayerRecord{ID: p, TokenHash: []byte("t"), Name: p})
		s.AddAnswer(id, game.AnswerRecord{PlayerID: p}, done)
		arrives(t, joined, p)
	}
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `select 1 from kuis.players where game_id = $1 and id = 'slow' for update`, id); err != nil {
		t.Fatal(err)
	}
	saved := map[string]chan struct{}{}
	together(s, func(plan *Store) {
		for _, p := range names {
			c, done := signal()
			saved[p] = c
			plan.AddAnswer(id, game.AnswerRecord{PlayerID: p, Item: 1}, done)
		}
	})
	arrives(t, saved["fast1"], "an answer from the same group")
	arrives(t, saved["fast2"], "an answer from the same group")
	select {
	case <-saved["slow"]:
		t.Fatal("the slow answer was not slow, so this test proves nothing")
	default:
	}
	tx.Rollback(t.Context())
	arrives(t, saved["slow"], "the slow answer")
	closeStore(t, s)
}

func TestLostConnectionsAreRetried(t *testing.T) {
	s, db := testStore(t)
	id := newGame(t, s)
	s.AddPlayer(id, game.PlayerRecord{ID: "a", TokenHash: []byte("t"), Name: "Ani"})
	for item := range 5 {
		if _, err := db.Exec(t.Context(), `select pg_terminate_backend(pid) from pg_stat_activity where usename = 'kuis_server'`); err != nil {
			t.Fatal(err)
		}
		saved, done := signal()
		s.AddAnswer(id, game.AnswerRecord{PlayerID: "a", Item: item}, done)
		arrives(t, saved, "an answer after a lost connection")
	}
	closeStore(t, s)
}

// relay passes connections on to the database until it is frozen. Then it still
// accepts them but answers nothing, like a network that drops packets.
type relay struct {
	mu     sync.Mutex
	frozen bool
	open   []net.Conn
}

func (r *relay) freeze(on bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.frozen = on
	for _, c := range r.open {
		c.Close()
	}
	r.open = nil
}

func (r *relay) serve(l net.Listener, target string) {
	for {
		c, err := l.Accept()
		if err != nil {
			return
		}
		r.mu.Lock()
		r.open = append(r.open, c)
		if !r.frozen {
			if db, err := net.Dial("tcp", target); err == nil {
				r.open = append(r.open, db)
				go func() { io.Copy(db, c); db.Close() }()
				go func() { io.Copy(c, db); c.Close() }()
			}
		}
		r.mu.Unlock()
	}
}

func TestHangingNetworkBlamesNobody(t *testing.T) {
	first, _ := testStore(t)
	closeStore(t, first)
	address, err := url.Parse(os.Getenv("TEST_DB_URL"))
	if err != nil {
		t.Fatal(err)
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	r := &relay{}
	go r.serve(l, address.Host)
	address.Host = l.Addr().String()
	s, err := Open(t.Context(), address.String(), "")
	if err != nil {
		t.Fatal(err)
	}
	id := newGame(t, s)
	r.freeze(true)
	var saved sync.WaitGroup
	for i := range 30 {
		p := fmt.Sprint("p", i)
		s.AddPlayer(id, game.PlayerRecord{ID: p, TokenHash: []byte("t"), Name: p})
		saved.Add(1)
		s.AddAnswer(id, game.AnswerRecord{PlayerID: p}, saved.Done)
	}
	time.Sleep(connectTimeout + 500*time.Millisecond)
	s.mu.Lock()
	if len(s.failed) > 0 || len(s.lanes) != 30 {
		t.Errorf("%d of %d lanes blamed for the network", len(s.failed), len(s.lanes))
	}
	s.mu.Unlock()
	r.freeze(false)
	all, done := signal()
	go func() { saved.Wait(); done() }()
	arrives(t, all, "every answer after the network came back")
	closeStore(t, s)
}

func TestUnsendableWriteLeavesItsGroup(t *testing.T) {
	s, _ := testStore(t)
	id := newGame(t, s)
	saved := []chan struct{}{}
	together(s, func(plan *Store) {
		for i := range 6 {
			p := fmt.Sprint("p", i)
			c, done := signal()
			plan.AddPlayer(id, game.PlayerRecord{ID: p, TokenHash: []byte("t"), Name: p})
			if i == 3 { // does not fit in the column, so it never reaches Postgres
				plan.AddAnswer(id, game.AnswerRecord{PlayerID: p, Item: 1 << 20}, func() { t.Error("confirmed") })
				continue
			}
			plan.AddAnswer(id, game.AnswerRecord{PlayerID: p}, done)
			saved = append(saved, c)
		}
	})
	for _, c := range saved {
		arrives(t, c, "a good answer")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	if left := s.Close(ctx); left != 2 {
		t.Errorf("%d writes left, want only the bad player's 2", left)
	}
}

func TestWhichStartErrorsLast(t *testing.T) {
	for code, want := range map[string]bool{"57P03": false, "53300": false, "28P01": true, "3D000": true} {
		if got := lasting(&pgconn.PgError{Code: code}); got != want {
			t.Errorf("%s: lasting is %v", code, got)
		}
	}
	if !lasting(fmt.Errorf("%w: x", errSetup)) || lasting(io.ErrUnexpectedEOF) {
		t.Error("a wrong setup lasts, a broken connection does not")
	}
}

func TestOpenWaitsForASlowStart(t *testing.T) {
	s, _ := testStore(t)
	closeStore(t, s)
	free, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	address, _ := url.Parse(os.Getenv("TEST_DB_URL"))
	target := address.Host
	address.Host = free.Addr().String()
	free.Close() // nothing answers here yet
	time.AfterFunc(700*time.Millisecond, func() {
		if l, err := net.Listen("tcp", address.Host); err == nil {
			(&relay{}).serve(l, target)
		}
	})
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	if s, err = Open(ctx, address.String(), ""); err != nil {
		t.Fatal(err)
	}
	closeStore(t, s)
}

func TestBadWriteDoesNotBlockTheRest(t *testing.T) {
	s, db := testStore(t)
	id := newGame(t, s)
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "ghost"}, func() { t.Error("an impossible answer was confirmed") })
	s.AddPlayer(id, game.PlayerRecord{ID: "a", TokenHash: []byte("t"), Name: "Ani"})
	saved, done := signal()
	s.AddAnswer(id, game.AnswerRecord{PlayerID: "a"}, done)
	arrives(t, saved, "a good answer")
	closeStore(t, s)
	if n := one[int](t, db, `select count(*) from kuis.answers where game_id = $1`, id); n != 1 {
		t.Errorf("%d answers", n)
	}
}

func TestServerRoleIsLimited(t *testing.T) {
	s, _ := testStore(t)
	defer closeStore(t, s)
	for _, sql := range []string{
		`drop table kuis.answers`, `create table kuis.x (id int)`, `create table public.x (id int)`,
		`alter table kuis.games add x int`, `delete from kuis.games`, `update kuis.answers set points = 0`, `update kuis.images set host_id = null`, `create role x`,
	} {
		if _, err := s.pool.Exec(t.Context(), sql); err == nil || !strings.Contains(err.Error(), "42501") {
			t.Errorf("%s: %v", sql, err)
		}
	}
	if _, err := Open(t.Context(), os.Getenv("TEST_DB_ADMIN_URL"), ""); err == nil || !strings.Contains(err.Error(), "too many rights") {
		t.Errorf("the owner's role was accepted: %v", err)
	}
}

func TestServerNeedsTheNewestMigration(t *testing.T) {
	s, db := testStore(t)
	closeStore(t, s)
	for _, c := range []struct{ what, away, back string }{
		{"the ID number", `alter table kuis.players rename column student_id to not_yet`, `alter table kuis.players rename column not_yet to student_id`},
		{"presets", `alter table kuis.presets rename to not_yet`, `alter table kuis.not_yet rename to presets`},
		{"cleaning up images", `alter table kuis.images rename column unused_since to not_yet`, `alter table kuis.images rename column not_yet to unused_since`},
	} {
		if _, err := db.Exec(context.Background(), c.away); err != nil {
			t.Fatal(err)
		}
		s, err := Open(t.Context(), os.Getenv("TEST_DB_URL"), "")
		if err == nil {
			closeStore(t, s)
		}
		if !errors.Is(err, errSetup) || !strings.Contains(err.Error(), "supabase/migrations") {
			t.Errorf("without the migration for %s: %v", c.what, err)
		}
		if _, err := db.Exec(context.Background(), c.back); err != nil {
			t.Fatal(err)
		}
	}
}

func TestUnsafeAddressesAreRefused(t *testing.T) {
	for address, ok := range map[string]bool{
		"postgres://u@db.example/x":                         false,
		"postgres://u@db.example/x?sslmode=disable":         false,
		"postgres://u@db.example/x?sslmode=require":         false,
		"postgres://u@db.example/x?sslmode=verify-full":     true,
		"postgres://u@localhost/x?sslmode=disable":          true,
		"postgres://u@localhost,db.example/x?sslmode=allow": false,
	} {
		cfg, err := pgx.ParseConfig(address)
		if err != nil {
			t.Fatal(err)
		}
		if err := checkTLS(cfg); (err == nil) != ok {
			t.Errorf("%s: %v", address, err)
		}
	}
}
