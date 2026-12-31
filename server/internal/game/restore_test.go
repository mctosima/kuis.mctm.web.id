package game

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

// LoadGames returns the recorded game the way a database would.
func (r *fakeRecorder) LoadGames(_ context.Context, finishedAfter time.Time) ([]SavedGame, error) {
	s := SavedGame{ID: 7, Title: r.game.Quiz.Title, Code: r.game.Code, Host: r.game.Host, HostTokenHash: r.game.HostTokenHash, Progress: r.progress, Idle: r.idle}
	copyJSON(r.game.Rules, &s.Settings)
	copyJSON(r.game.Items, &s.Items)
	if s.Progress.Phase == "" {
		s.Progress.Phase = "lobby" // the column's default
	}
	if s.Progress.Finished {
		s.FinishedAt = finishedAfter.Add(time.Minute)
	}
	for _, p := range r.players {
		if !slices.Contains(r.removed, p.ID) {
			s.Players = append(s.Players, p)
		}
	}
	for _, a := range r.answers {
		if !slices.Contains(r.removed, a.PlayerID) {
			a.Took = a.Took.Truncate(time.Millisecond)
			s.Answers = append(s.Answers, a)
		}
	}
	return append(r.others, s), r.err
}

func copyJSON(from, to any) {
	raw, err := json.Marshal(from)
	if err == nil {
		err = json.Unmarshal(raw, to)
	}
	if err != nil {
		panic(err)
	}
}

// restart replaces the server. Only what was recorded and what the browsers
// remember survives; everyone reconnects.
func (tb *table) restart() {
	tb.t.Helper()
	tb.clock = tb.clock.Add(time.Second)
	hub := NewHub(tb.hub.limits, tb.hub.rec)
	hub.now = func() time.Time { return tb.clock }
	hub.ShowImages(tb.hub.images)
	if n, err := hub.Restore(tb.t.Context()); err != nil || n != 1 {
		tb.t.Fatalf("%d games restored, err %v", n, err)
	}
	tb.hub, tb.host = hub, &fakeConn{}
	var err error
	if tb.hostSes, err = hub.Host(Message{Code: tb.code, Token: tb.token}, tb.owner, tb.host); err != nil {
		tb.t.Fatal(err)
	}
	for name, old := range tb.conns {
		c := &fakeConn{}
		if tb.ses[name], err = hub.Join(Message{Code: tb.code, Token: old.token}, c); err != nil {
			tb.t.Fatalf("%s: %v", name, err)
		}
		tb.conns[name] = c
	}
}

// interrupt restarts the server and checks the pause before resuming.
func (tb *table) interrupt() {
	tb.t.Helper()
	before := tb.host.last.PhaseID
	tb.restart()
	tb.clock = tb.clock.Add(2 * time.Minute) // time passes, and nothing may happen
	tb.hub.Tick()
	tb.phase(paused)
	if tb.host.last.PhaseID <= before {
		tb.t.Error("a click from before the restart could still count")
	}
	for name, c := range tb.conns {
		if c.last.Phase != paused || c.last.Question != nil || c.last.Reveal != nil || c.last.Me.Answer != nil {
			tb.t.Errorf("%s sees more than the pause: %+v", name, c.last)
		}
	}
	tb.pick("Ani", 0, 0) // ignored
	tb.press("next", "close", "reveal", "skip_warmup", "add_time")
	tb.phase(paused)
	tb.press("resume")
}

// A game that is interrupted in every phase ends exactly like one that is not.
func TestRestartChangesNoScore(t *testing.T) {
	const rules = `{"speed_bonus.max":997,"tie_break":"answer_time","time_limit":20,"revote.time_limit":10,"auto_advance":5}`
	run := func(restarts bool) []ScoreRow {
		tb, _ := playRecorded(t, rules, "Ani", "Budi", "Cici")
		cut := func(want phase, left time.Duration) {
			t.Helper()
			if restarts {
				tb.interrupt()
			}
			tb.phase(want)
			if ms := tb.host.last.RemainingMS; restarts && (left == 0) != (ms == nil) || ms != nil && *ms != left.Milliseconds() {
				t.Errorf("%s: %v ms left, want %v", want, ms, left)
			}
		}
		if restarts {
			tb.restart() // a waiting room needs no pause
		}
		tb.phase(lobby)
		tb.press("start")
		cut(question, 20*time.Second) // the warm-up
		tb.press("skip_warmup")
		tb.clock = tb.clock.Add(1234567 * time.Microsecond)
		tb.pick("Ani", 1, 2)
		if restarts {
			tb.interrupt()
			if a := tb.conns["Ani"].last.Me.Answer; a == nil || a.Option != 1 || a.Level != 2 || !a.Locked || !a.Saved {
				t.Errorf("Ani's answer after the restart: %+v", a)
			}
			tb.pick("Ani", 0, 0) // still locked
		} else {
			tb.clock = tb.clock.Add(-1234567 * time.Microsecond)
		}
		tb.clock = tb.clock.Add(3 * time.Second)
		tb.pick("Budi", 0, 1)
		tb.press("close")
		cut(closed, 0)
		tb.press("discuss")
		cut(discussion, 120*time.Second)
		tb.press("revote")
		cut(revote, 10*time.Second)
		tb.clock = tb.clock.Add(777 * time.Millisecond)
		tb.pick("Budi", 1, 2)
		tb.pick("Cici", 1, 0)
		tb.press("close")
		cut(closed, 0)
		if tb.host.last.Host.CanDiscuss || len(tb.host.last.Host.Distributions) != 2 {
			t.Error("the first vote was forgotten")
		}
		tb.press("reveal")
		cut(result, 5*time.Second)
		tb.wait(5 * time.Second) // goes on by itself again
		cut(question, 20*time.Second)
		tb.press("end")
		if restarts {
			tb.restart() // the final screen needs no pause, and stays
			tb.phase(finished)
			if len(tb.conns["Ani"].last.Me.Recap) != 1 {
				t.Error("the recap is gone")
			}
		}
		return tb.host.last.Host.Leaderboard
	}
	want, got := run(false), run(true)
	if want[0].Total == 0 || !reflect.DeepEqual(got, want) {
		t.Errorf("with restarts %+v\nwithout %+v", got, want)
	}
}

// The teacher's windows compare these numbers to know which one has the game.
func TestClaimRisesWithEveryWindow(t *testing.T) {
	tb, _ := playRecorded(t, `{}`, "Ani")
	last := tb.host.last.Host.Claim
	rises := func(when string) {
		t.Helper()
		if got := tb.host.last.Host.Claim; got <= last {
			t.Errorf("%s: claim %d after %d", when, got, last)
		}
		last = tb.host.last.Host.Claim
	}
	open := func() {
		t.Helper()
		tb.host = &fakeConn{}
		var err error
		if tb.hostSes, err = tb.hub.Host(Message{Code: tb.code, Token: tb.token}, tb.owner, tb.host); err != nil {
			t.Fatal(err)
		}
	}
	open()
	rises("a second window in the same millisecond")
	tb.clock = tb.clock.Add(-time.Hour)
	open()
	rises("after the clock was set back")
	tb.clock = tb.clock.Add(time.Hour)
	tb.press("start")
	if got := tb.host.last.Host.Claim; got != last {
		t.Errorf("a new phase changed the claim from %d to %d", last, got)
	}
	tb.restart()
	rises("after a restart")
	for _, raw := range tb.conns["Ani"].all {
		if strings.Contains(raw, `"claim"`) {
			t.Errorf("a player got the claim: %s", raw)
		}
	}
	if !strings.Contains(tb.host.all[0], `"claim":`) {
		t.Error("the teacher's first state has no claim")
	}
}

func TestImagesAfterARestart(t *testing.T) {
	tb := playWith(t, &fakeRecorder{}, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	tb.restart()
	if ani := tb.conns["Ani"].last; ani.Question != nil || tb.host.last.Host.NextImage != "https://gambar/"+picture {
		t.Errorf("paused: %+v, %+v", ani.Question, tb.host.last.Host)
	}
	tb.press("resume")
	if q := tb.conns["Ani"].last.Question; q == nil || q.Image != "https://gambar/"+picture {
		t.Errorf("resumed: %+v", q)
	}
}

func TestSecondRestartWhilePaused(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani", "Budi", "Cici")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	tb.restart()
	tb.hub.Handle(tb.hostSes, Message{Type: "kick", PlayerID: tb.ses["Cici"].player.id})
	delete(tb.conns, "Cici")
	if rec.progress.Phase != "question" {
		t.Errorf("recorded phase %q", rec.progress.Phase)
	}
	tb.interrupt()
	tb.phase(question)
	if h := tb.host.last.Host; len(h.Players) != 2 || h.Answered != 1 {
		t.Errorf("%+v", h)
	}
}

func TestResumedQuestionWaitsForMissingPhones(t *testing.T) {
	tb, _ := playRecorded(t, `{`+noWarmup+`}`, "Ani", "Budi")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	budi := tb.conns["Budi"]
	delete(tb.conns, "Budi") // the phone sleeps during the restart
	tb.restart()
	tb.wait(time.Minute)
	tb.press("resume")
	tb.wait(15 * time.Second)
	tb.phase(question)
	tb.conns["Budi"] = &fakeConn{}
	var err error
	if tb.ses["Budi"], err = tb.hub.Join(Message{Code: tb.code, Token: budi.token}, tb.conns["Budi"]); err != nil {
		t.Fatal(err)
	}
	tb.pick("Budi", 1, 2)
	tb.wait(time.Second)
	tb.phase(closed)
	tb.press("reveal", "next") // from here on, a phone that is away does not hold up the class
	tb.hub.Leave(tb.ses["Budi"])
	tb.pick("Ani", 1, 2)
	tb.wait(DefaultLimits.ReconnectGrace)
	tb.phase(closed)
}

func TestClosedWaitingRoomIsGone(t *testing.T) {
	tb, rec := playRecorded(t, `{}`, "Ani")
	tb.press("end")
	if tb.host.closed != "cancelled" || tb.conns["Ani"].closed != "cancelled" || tb.conns["Ani"].last.Phase != lobby {
		t.Errorf("host %q, Ani %q", tb.host.closed, tb.conns["Ani"].closed)
	}
	if !rec.progress.Finished {
		t.Error("it would come back after a restart")
	}
	if err := tb.join("Budi"); err != ErrNotFound {
		t.Errorf("joining: %v", err)
	}
	if n, err := NewHub(DefaultLimits, rec).Restore(t.Context()); n != 0 || err != nil {
		t.Errorf("%d games after a restart, %v", n, err)
	}
}

func TestAbandonedGameIsFinishedNotReopened(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	tb.press("close", "reveal")
	hub := NewHub(DefaultLimits, rec)
	for idle, seats := range map[time.Duration]int{10 * time.Minute: 1, DefaultLimits.HostHold: 0} {
		rec.idle = idle
		if _, err := hub.Restore(t.Context()); err != nil || hub.seats(hub.now()) != seats {
			t.Errorf("idle for %v: %d seats held, want %d (%v)", idle, hub.seats(hub.now()), seats, err)
		}
		hub = NewHub(DefaultLimits, rec)
	}
	rec.idle = DefaultLimits.ResumeWithin - time.Second
	if n, err := hub.Restore(t.Context()); n != 1 || err != nil || rec.progress.Finished {
		t.Fatalf("a recent game: %d opened, %v", n, err)
	}
	hub, rec.idle = NewHub(DefaultLimits, rec), DefaultLimits.ResumeWithin
	if n, err := hub.Restore(t.Context()); n != 1 || err != nil || hub.games[tb.code].phase != finished {
		t.Fatalf("an abandoned game: %d opened, %v", n, err)
	}
	if !rec.progress.Finished || !reflect.DeepEqual(rec.scores, []int{1000}) {
		t.Errorf("the report is not kept: finished %v, scores %v", rec.progress.Finished, rec.scores)
	}
}

// The server stopped before the scores of a finished game were stored, so answers may be missing too. Scores made up
// from what is left would hide that from the report.
func TestRestartDoesNotHideMissingScores(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	tb.press("close", "reveal", "end")
	rec.answers, rec.scores = nil, nil
	if n, err := NewHub(DefaultLimits, rec).Restore(t.Context()); n != 1 || err != nil || len(rec.scores) != 0 {
		t.Errorf("%d opened, %v, scores %v", n, err, rec.scores)
	}
}

func TestPausedGameEndsWithoutItsTeacher(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	tb.restart()
	tb.hub.Leave(tb.hostSes)
	tb.wait(DefaultLimits.HostHold)
	if !rec.progress.Finished {
		t.Error("the game waits forever")
	}
}

// Answers are stored on another connection than the progress, so the server can
// stop when only the answers have arrived.
func TestAnswersAheadOfProgress(t *testing.T) {
	tb, rec := playRecorded(t, `{}`, "Ani", "Budi")
	lobbyProgress := rec.progress
	tb.press("start", "skip_warmup")
	tb.pick("Ani", 1, 2)
	first := rec.progress
	tb.press("close", "discuss", "revote")
	tb.pick("Ani", 1, 2)

	late := rec.answers
	rec.progress = first // the revote is not recorded yet
	tb.interrupt()
	tb.phase(revote)
	if tb.host.last.Host.Answered != 1 {
		t.Error("Ani's second answer is lost")
	}
	tb.pick("Budi", 1, 0)
	tb.press("close", "reveal", "next")
	tb.pick("Ani", 1, 2)

	rec.progress = first // not even that the first question was finished
	tb.interrupt()
	tb.phase(question)
	if tb.host.last.Number != 2 {
		t.Errorf("question %d", tb.host.last.Number)
	}
	tb.total("Ani", 1000)

	rec.answers, rec.progress = late[:1], lobbyProgress
	tb.interrupt()
	tb.phase(question)
	if tb.host.last.Number != 1 || tb.host.last.Warmup {
		t.Errorf("question %d", tb.host.last.Number)
	}
}

func TestDamagedGamesAreLeftOut(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	damage := map[string]func(*SavedGame){
		"phase":                       func(s *SavedGame) { s.Progress.Phase = "x" },
		"position":                    func(s *SavedGame) { s.Progress.Item, s.Answers = 9, nil },
		"rounds":                      func(s *SavedGame) { s.Progress.Items, s.Answers = nil, nil },
		"order":                       func(s *SavedGame) { s.Items[0].Order = []int{0, 0, 1, 2} },
		"question":                    func(s *SavedGame) { s.Items[0].Question.Correct = 9 },
		"option":                      func(s *SavedGame) { s.Answers[0].Option = 9 },
		"item":                        func(s *SavedGame) { s.Answers[0].Item = 9 },
		"player":                      func(s *SavedGame) { s.Players = nil },
		"setting":                     func(s *SavedGame) { s.Settings["x"] = json.RawMessage("1") },
		"old game with the same code": func(*SavedGame) {},
	}
	broken := []SavedGame{}
	for _, change := range damage {
		s, _ := rec.LoadGames(t.Context(), tb.clock)
		change(&s[0])
		s[0].ID = 1
		broken = append(broken, s[0])
	}
	rec.others = broken
	tb.restart() // fails unless exactly the good game is back
	tb.phase(paused)
	if tb.hub.games[tb.code].id != 7 || len(tb.host.last.Host.Players) != 1 {
		t.Error("the wrong game was opened")
	}
}

// The rules of a running game were fixed when it was opened, so limits that came with a later release do not count.
func TestGameWithOldSettingsIsReopened(t *testing.T) {
	tb, rec := playRecorded(t, `{}`, "Ani")
	load := func() SavedGame {
		s, _ := rec.LoadGames(t.Context(), tb.clock)
		return s[0]
	}
	long := strings.Repeat("x", 3000)
	for name, value := range map[string]string{
		"confidence.levels": `[{"label":"` + long[:60] + `","correct":400,"wrong":0},{"label":"Yakin","correct":700,"wrong":-200},{"label":"yakin","correct":1000,"wrong":-800}]`,
		"warmup.question":   `{"type":"true_false","text":"` + long + `","options":["Benar","Salah"],"correct":1,"explanation":""}`,
	} {
		s := load()
		s.Settings[name] = json.RawMessage(value)
		if g, err := restoreGame(s, tb.clock, tb.hub.limits); err != nil {
			t.Errorf("%s: not reopened: %v", name, err)
		} else if name == "confidence.levels" && g.rules.ConfidenceLevels[0].Label != long[:60] {
			t.Errorf("the levels became %+v", g.rules.ConfidenceLevels)
		}
	}
}

// A game that was opened before a setting existed goes on without that feature.
func TestGameFromBeforeIDNumbersIsReopened(t *testing.T) {
	tb, rec := playRecorded(t, `{}`, "Ani")
	s, _ := rec.LoadGames(t.Context(), tb.clock)
	for _, key := range []string{"join.student_id", "join.student_id_label", "join.student_id_hint"} {
		if _, ok := s[0].Settings[key]; !ok {
			t.Fatalf("%s is not stored with the game", key)
		}
		delete(s[0].Settings, key)
	}
	g, err := restoreGame(s[0], tb.clock, tb.hub.limits)
	if err != nil || g.rules.StudentID != "off" {
		t.Errorf("not reopened, or with an ID number: %v", err)
	}
}

func TestRestoreReportsAnUnreachableDatabase(t *testing.T) {
	if _, err := NewHub(DefaultLimits, &fakeRecorder{err: fmt.Errorf("down")}).Restore(t.Context()); err == nil || !strings.Contains(err.Error(), "down") {
		t.Errorf("err %v", err)
	}
	if n, err := NewHub(DefaultLimits, nil).Restore(t.Context()); n != 0 || err != nil {
		t.Errorf("without a database: %d, %v", n, err)
	}
}

// A release can add a setting while a class plays. The game goes on with the default of that setting.
func TestRestoreAGameFromBeforeASetting(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	old, err := rec.LoadGames(t.Context(), tb.clock)
	if err != nil {
		t.Fatal(err)
	}
	delete(old[0].Settings, "report.grade_round")
	g, err := restoreGame(old[0], tb.clock, DefaultLimits)
	if err != nil || g.phase != paused || g.rules.GradeRound != "last" {
		t.Fatalf("%+v, %v", g, err)
	}
}
