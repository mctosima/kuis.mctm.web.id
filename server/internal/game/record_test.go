package game

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

// fakeRecorder holds every "saved" call until the test lets it through.
type fakeRecorder struct {
	err      error
	game     GameRecord
	players  []PlayerRecord
	idle     time.Duration // how long ago the last thing happened
	others   []SavedGame   // more games that LoadGames returns
	removed  []string
	answers  []AnswerRecord
	pending  []func()
	scores   []int
	progress ProgressRecord
}

func (r *fakeRecorder) CreateGame(_ context.Context, g GameRecord) (int64, error) {
	r.game = g
	return 7, r.err
}
func (r *fakeRecorder) AddPlayer(_ int64, p PlayerRecord)     { r.players = append(r.players, p) }
func (r *fakeRecorder) RemovePlayer(_ int64, player string)   { r.removed = append(r.removed, player) }
func (r *fakeRecorder) SetScore(_ int64, _ string, score int) { r.scores = append(r.scores, score) }
func (r *fakeRecorder) SetProgress(_ int64, p ProgressRecord) { r.progress = p }
func (r *fakeRecorder) AddAnswer(_ int64, a AnswerRecord, saved func()) {
	r.answers, r.pending = append(r.answers, a), append(r.pending, saved)
}

func playRecorded(t *testing.T, overrides string, names ...string) (*table, *fakeRecorder) {
	rec := &fakeRecorder{}
	return playWith(t, rec, overrides, names...), rec
}

func TestPhoneSaysSavedOnlyAfterItIs(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`,"reveal.correct_answer":"at_end"}`, "Ani", "Budi")
	tb.press("start")
	tb.pick("Ani", 1, -1)
	if len(rec.answers) != 0 {
		t.Fatal("a draft was recorded as an answer")
	}
	tb.pick("Ani", 1, 2)
	mine := func() *AnswerView { return tb.conns["Ani"].last.Me.Answer }
	if !mine().Locked || mine().Saved {
		t.Fatalf("before saving: %+v", mine())
	}
	// The class goes on while the database is slow, and the phone stays honest.
	tb.pick("Budi", 0, 0)
	tb.wait(time.Second)
	tb.phase(closed)
	tb.press("reveal")
	if mine().Saved {
		t.Fatal("told the phone too early")
	}
	rec.pending[0]()
	if !mine().Saved || tb.conns["Budi"].last.Me.Answer.Saved {
		t.Error("only Ani's answer is saved now")
	}
}

func TestWithoutDatabaseAnswersCountAsSaved(t *testing.T) {
	tb := play(t, `{`+noWarmup+`}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	if !tb.conns["Ani"].last.Me.Answer.Saved {
		t.Error("the phone would wait forever")
	}
}

func TestWhatIsRecorded(t *testing.T) {
	tb, rec := playRecorded(t, `{"confidence.on_timeout":"lowest"}`, "Ani", "Budi", "Cici")
	if len(rec.game.Items) != 3 || !rec.game.Items[0].Warmup || rec.game.Code != tb.code {
		t.Errorf("game: %+v", rec.game)
	}
	tb.press("start", "skip_warmup")
	tb.pick("Ani", 1, 2)
	tb.pick("Budi", 0, -1)
	tb.press("close") // Budi's draft becomes an answer at the lowest level
	tb.press("discuss", "revote")
	tb.clock = tb.clock.Add(3 * time.Second)
	tb.pick("Budi", 1, 1)
	tb.press("close", "reveal")

	type row struct{ item, round, option, level, points int }
	got := []row{}
	for _, a := range rec.answers {
		got = append(got, row{a.Item, a.Round, a.Option, *a.Level, a.Points})
	}
	if want := []row{{1, 0, 1, 2, 1000}, {1, 0, 0, 0, 0}, {1, 1, 1, 1, 700}}; !reflect.DeepEqual(got, want) {
		t.Errorf("answers %v, want %v", got, want)
	}
	p := rec.progress
	if p.Phase != "result" || p.Item != 1 || !p.Items[1].Revealed || len(p.Items[1].Rounds) != 2 || p.Items[1].Rounds[1].ElapsedMS != 3000 {
		t.Errorf("progress: %+v", p)
	}
	kicked := tb.ses["Cici"].player.id
	tb.hub.Handle(tb.hostSes, Message{Type: "kick", PlayerID: kicked})
	tb.press("end")
	if !reflect.DeepEqual(rec.removed, []string{kicked}) || !reflect.DeepEqual(rec.scores, []int{500, 350}) || !rec.progress.Finished {
		t.Errorf("removed %v, scores %v, finished %v", rec.removed, rec.scores, rec.progress.Finished)
	}
}

func TestAnswerWithoutBettingHasNoLevel(t *testing.T) {
	tb, rec := playRecorded(t, `{`+noWarmup+`,"confidence.enabled":false}`, "Ani")
	tb.press("start")
	tb.pick("Ani", 1, -1)
	if len(rec.answers) != 1 || rec.answers[0].Level != nil {
		t.Errorf("%+v", rec.answers)
	}
}

func TestGameDoesNotOpenUnrecorded(t *testing.T) {
	hub := NewHub(DefaultLimits, &fakeRecorder{err: errors.New("down")})
	q, _ := ParseQuiz([]byte(`{"title":"x","questions":[{"type":"true_false","text":"x","options":["a","b"],"correct":1}]}`))
	if _, _, err := hub.Create(t.Context(), q, 0); err == nil || len(hub.games)+len(hub.opening) != 0 {
		t.Errorf("err %v, %d games", err, len(hub.games))
	}
}
