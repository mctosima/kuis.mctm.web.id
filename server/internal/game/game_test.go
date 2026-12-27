package game

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"kuis/internal/settings"
)

type fakeConn struct {
	last   State
	all    []string // every message as JSON, to look for leaks
	closed string
	token  string // what a real phone would remember
}

func (c *fakeConn) Send(v any) {
	raw, _ := json.Marshal(v)
	c.all = append(c.all, string(raw))
	switch m := v.(type) {
	case State:
		c.last = m
	case map[string]string:
		c.token = m["token"]
	}
}
func (c *fakeConn) Close(reason string) { c.closed = reason }

type table struct {
	t       *testing.T
	hub     *Hub
	clock   time.Time
	code    string
	token   string
	owner   int64
	host    *fakeConn
	hostSes *Session
	conns   map[string]*fakeConn
	ses     map[string]*Session
}

const (
	secret  = "PEMBAHASAN-RAHASIA"
	picture = "gambar-rahasia.png"
)

// play starts a game with two questions (correct option B) and the given settings.
func play(t *testing.T, overrides string, names ...string) *table {
	t.Helper()
	return playWith(t, nil, overrides, names...)
}

func playWith(t *testing.T, rec Recorder, overrides string, names ...string) *table {
	t.Helper()
	quiz := fmt.Sprintf(`{"title":"Uji","settings":%s,"questions":[
		{"type":"multiple_choice","text":"Satu","options":["a1","b1","c1","d1"],"correct":2,"explanation":"%s","image":"%s"},
		{"type":"multiple_choice","text":"Dua","options":["a2","b2","c2"],"correct":2,"explanation":"%s","image":"%s"}]}`, overrides, secret, picture, secret, picture)
	q, err := ParseQuiz([]byte(quiz))
	if err != nil {
		t.Fatal(err)
	}
	limits := DefaultLimits
	limits.MaxPlayers = 5
	tb := &table{t: t, hub: NewHub(limits, rec), clock: time.Unix(1000, 0), owner: 5, host: &fakeConn{}, conns: map[string]*fakeConn{}, ses: map[string]*Session{}}
	tb.hub.now = func() time.Time { return tb.clock }
	tb.hub.ShowImages("https://gambar/")
	tb.code, tb.token, err = tb.hub.Create(t.Context(), q, tb.owner)
	if err != nil {
		t.Fatal(err)
	}
	if tb.hostSes, err = tb.hub.Host(Message{Code: tb.code, Token: tb.token}, tb.owner, tb.host); err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if err := tb.join(n); err != nil {
			t.Fatal(err)
		}
	}
	return tb
}

func (tb *table) join(name string) error {
	c := &fakeConn{}
	s, err := tb.hub.Join(Message{Code: tb.code, Name: name}, c)
	if err == nil {
		tb.conns[name], tb.ses[name] = c, s
	}
	return err
}

func (tb *table) press(kinds ...string) {
	for _, k := range kinds {
		tb.hub.Handle(tb.hostSes, Message{Type: k, PhaseID: tb.host.last.PhaseID})
	}
}

// pick answers with a display position; level -1 leaves only a draft.
func (tb *table) pick(name string, option, level int) {
	m := Message{Type: "answer", PhaseID: tb.host.last.PhaseID, Option: option}
	if level >= 0 {
		m.Level = &level
	}
	tb.hub.Handle(tb.ses[name], m)
}

func (tb *table) wait(d time.Duration) {
	tb.clock = tb.clock.Add(d)
	tb.hub.Tick()
}

func (tb *table) phase(want phase) {
	tb.t.Helper()
	if got := tb.host.last.Phase; got != want {
		tb.t.Fatalf("phase %s, want %s", got, want)
	}
}

func (tb *table) total(name string, want int) {
	tb.t.Helper()
	if got := tb.conns[name].last.Me.Total; got != want {
		tb.t.Errorf("%s has %d points, want %d", name, got, want)
	}
}

const noWarmup = `"warmup.enabled":false`

func TestDefaultRoundWithWarmup(t *testing.T) {
	tb := play(t, `{}`, "Ani", "Budi", "Cici")
	tb.press("start")
	if !tb.host.last.Warmup || tb.host.last.Total != 2 {
		t.Fatalf("warm-up missing: %+v", tb.host.last)
	}
	tb.pick("Ani", 2, 2)
	tb.press("close", "discuss")
	tb.phase(closed) // no discussion during the warm-up
	tb.press("reveal")
	if p := tb.conns["Ani"].last.Me.Points; p == nil || *p != 1000 {
		t.Error("warm-up should show what the answer would have earned")
	}
	tb.total("Ani", 0)
	tb.press("next")

	tb.pick("Ani", 1, 2)
	tb.pick("Budi", 0, 2)
	tb.pick("Cici", 1, 0)
	tb.wait(time.Second)
	tb.phase(closed) // everyone answered
	tb.press("reveal")
	tb.total("Ani", 1000)
	tb.total("Budi", -800)
	tb.total("Cici", 400)
	if r := tb.conns["Cici"].last.Me.Rank; r == nil || *r != 2 {
		t.Error("wrong rank for Cici")
	}
	tb.press("next", "close", "reveal", "next")
	tb.phase(finished)
	if len(tb.host.last.Host.Podium) != 3 || len(tb.conns["Ani"].last.Me.Recap) != 2 {
		t.Error("final screens are incomplete")
	}
}

func TestDraftOnTimeout(t *testing.T) {
	for mode, want := range map[string]int{"lowest": 400, "discard": 0} {
		tb := play(t, `{`+noWarmup+`,"confidence.on_timeout":"`+mode+`","time_limit":20}`, "Ani")
		tb.press("start")
		tb.pick("Ani", 0, -1)
		tb.pick("Ani", 1, -1) // a draft may change
		tb.wait(19 * time.Second)
		tb.phase(question)
		tb.wait(time.Second)
		tb.phase(closed)
		tb.press("reveal")
		tb.total("Ani", want)
	}
}

func TestLockedAnswerAndStaleClicks(t *testing.T) {
	tb := play(t, `{`+noWarmup+`}`, "Ani", "Budi")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	tb.pick("Ani", 0, 0)
	stale := tb.host.last.PhaseID
	tb.press("close")
	tb.hub.Handle(tb.hostSes, Message{Type: "reveal", PhaseID: stale})
	tb.phase(closed)
	tb.pick("Budi", 1, 2) // too late
	tb.press("reveal")
	tb.total("Ani", 1000)
	tb.total("Budi", 0)
}

func TestRevoteScoring(t *testing.T) {
	for mode, want := range map[string]int{"half_half": 100, "last": 1000, "first": -800, "unscored": 0} {
		tb := play(t, `{`+noWarmup+`,"revote.scoring":"`+mode+`","revote.time_limit":10}`, "Ani", "Budi")
		tb.press("start")
		tb.pick("Ani", 0, 2)
		tb.pick("Budi", 1, 2)
		tb.press("close")
		if !tb.host.last.Host.SuggestDiscuss {
			t.Error("50% correct should suggest a discussion")
		}
		if tb.host.last.Host.Distributions != nil {
			t.Error("round 1 distribution shown before the discussion")
		}
		tb.press("discuss")
		if tb.conns["Ani"].last.RevoteScoring != mode {
			t.Error("phones must know the scoring before the revote")
		}
		tb.wait(10 * time.Minute)
		tb.phase(discussion) // the teacher decides when to vote again
		tb.press("revote")
		if *tb.host.last.RemainingMS != 10000 {
			t.Error("revote.time_limit ignored")
		}
		tb.pick("Ani", 1, 2)
		tb.press("close")
		if len(tb.host.last.Host.Distributions) != 2 || tb.host.last.Reveal != nil {
			t.Error("after the revote: show both rounds, but not the answer yet")
		}
		tb.press("discuss")
		tb.phase(closed) // only one discussion per question
		tb.press("reveal")
		tb.total("Ani", want)
		if r := tb.conns["Ani"].last.Me.Rounds; len(r) != 2 || r[0] != -800 || r[1] != 1000 {
			t.Errorf("points per round: %v", r)
		}
	}
}

func TestSuggestRangeIsConfigurable(t *testing.T) {
	tb := play(t, `{`+noWarmup+`,"discussion.suggest_min":60}`, "Ani", "Budi")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	tb.pick("Budi", 0, 2)
	tb.press("close")
	if h := tb.host.last.Host; h.SuggestDiscuss || !h.CanDiscuss {
		t.Errorf("suggest=%v can=%v", h.SuggestDiscuss, h.CanDiscuss)
	}
}

func TestNoConfidenceSpeedBonusMultiplier(t *testing.T) {
	tb := play(t, `{`+noWarmup+`,"confidence.enabled":false,"points.correct":600,"points.wrong":-100,
		"speed_bonus.max":500,"points.multiplier":2,"time_limit":20,"score.floor_at_zero":true}`, "Ani", "Budi")
	tb.press("start")
	tb.clock = tb.clock.Add(10 * time.Second)
	tb.pick("Ani", 1, -1) // no confidence step: the pick is final
	tb.pick("Budi", 0, -1)
	tb.wait(0)
	tb.phase(closed)
	tb.press("reveal")
	tb.total("Ani", 1700) // (600 + 250) * 2
	tb.total("Budi", 0)   // -200, displayed as 0
	if rows := tb.host.last.Host.Leaderboard; rows[1].Rank != 2 {
		t.Error("ranking must use the real total")
	}
}

func TestAnswerNeverLeaksBeforeReveal(t *testing.T) {
	for _, extra := range []string{``, `,"reveal.correct_answer":"at_end"`, `,"reveal.correct_answer":"never"`} {
		tb := play(t, `{`+noWarmup+extra+`}`, "Ani", "Budi")
		tb.press("start")
		tb.pick("Ani", 1, 2)
		tb.pick("Budi", 0, 1)
		tb.press("close", "discuss", "revote", "close")
		if extra != "" {
			tb.press("reveal")
		}
		for who, c := range map[string]*fakeConn{"host": tb.host, "Ani": tb.conns["Ani"]} {
			log := strings.Join(c.all, "\n")
			if strings.Contains(log, secret) || strings.Contains(log, `"correct":1}`) || strings.Contains(log, `"correct":1,"exp`) {
				t.Errorf("%s%s received the answer early", who, extra)
			}
			if strings.Contains(log, `"right":true`) {
				t.Errorf("%s%s was told the result early", who, extra)
			}
		}
		tb.total("Ani", 0)
		if tb.host.last.Host.Leaderboard != nil {
			t.Error("leaderboard gives the answer away")
		}
	}
}

// Whoever has the address of an image can see it, so a phone gets it with the question and not before. Only the teacher's laptop loads the next one early.
func TestImagesComeWithTheirQuestion(t *testing.T) {
	const one, two = "https://gambar/satu-" + picture, "https://gambar/dua-" + picture
	for _, onPhone := range []bool{true, false} {
		tb := play(t, fmt.Sprintf(`{"question_on_phone":%v}`, onPhone), "Ani")
		g := tb.hub.games[tb.code]
		g.items[1].q.Image, g.items[2].q.Image = "satu-"+picture, "dua-"+picture
		ani := tb.conns["Ani"]
		see := func(when, projector, next, phone string) {
			t.Helper()
			tb.hub.Tick()
			image := func(q *QuestionView) string {
				if q == nil {
					return ""
				}
				return q.Image
			}
			if !onPhone {
				phone = ""
			}
			if a, b, c := image(tb.host.last.Question), tb.host.last.Host.NextImage, image(ani.last.Question); a != projector || b != next || c != phone {
				t.Errorf("on phone %v, %s: projector %q, next %q, phone %q", onPhone, when, a, b, c)
			}
		}
		tb.press("start")
		see("warm-up", "", one, "")
		tb.press("skip_warmup")
		for _, image := range []string{one, two} {
			next := two
			if image == two {
				next = ""
			}
			see("question", image, next, image)
			if log := strings.Join(ani.all, "\n"); image == one && (strings.Contains(log, "dua-") || strings.Contains(log, "next_image")) {
				t.Error("the phone was told about the next image")
			}
			tb.pick("Ani", 1, 2)
			tb.press("close", "discuss")
			see("discussion", image, next, image)
			tb.press("revote", "close", "reveal")
			see("result", image, next, image)
			tb.press("next")
		}
		tb.phase(finished)
		if r := ani.last.Me.Recap; len(r) != 2 || r[0].Image != one || r[1].Image != two {
			t.Errorf("recap: %+v", r)
		}
	}
}

func TestImagesTurnedOff(t *testing.T) {
	tb := play(t, `{`+noWarmup+`}`, "Ani")
	tb.hub.games[tb.code].images = ""
	tb.host.all, tb.conns["Ani"].all = nil, nil // the waiting room named the first one
	tb.press("start")
	for range 2 {
		tb.pick("Ani", 1, 2)
		tb.press("close", "reveal", "next")
	}
	tb.phase(finished)
	for who, c := range map[string]*fakeConn{"host": tb.host, "Ani": tb.conns["Ani"]} {
		if strings.Contains(strings.Join(c.all, "\n"), picture) {
			t.Errorf("%s was told about an image", who)
		}
	}
}

func TestRevealAtEndAndNever(t *testing.T) {
	for mode, correct := range map[string]string{"at_end": "b1", "never": ""} {
		tb := play(t, `{`+noWarmup+`,"reveal.correct_answer":"`+mode+`"}`, "Ani")
		tb.press("start")
		tb.pick("Ani", 1, 2)
		tb.press("close", "reveal", "next", "close", "reveal", "next")
		me := tb.conns["Ani"].last.Me
		if me.Total != 1000 || me.Recap[0].Correct != correct {
			t.Errorf("%s: %+v", mode, me)
		}
	}
}

func TestShuffledOptionsScoreCorrectly(t *testing.T) {
	for range 20 {
		tb := play(t, `{`+noWarmup+`,"shuffle_options":"per_player"}`, "Ani", "Budi")
		tb.press("start")
		if tb.host.last.Question.Letters {
			t.Fatal("projector must not show letters when phones differ")
		}
		for name, c := range tb.conns {
			for pos, text := range c.last.Question.Options {
				if text == "b1" {
					tb.pick(name, pos, 2)
				}
			}
		}
		tb.press("close", "reveal")
		tb.total("Ani", 1000)
		tb.total("Budi", 1000)
		d := tb.host.last.Host.Distributions[0]
		if d[*tb.host.last.Reveal.Correct] != 2 {
			t.Fatal("distribution uses the wrong order")
		}
	}
}

func TestQuestionHiddenOnPhone(t *testing.T) {
	tb := play(t, `{`+noWarmup+`,"question_on_phone":false,"shuffle_options":"per_player"}`, "Ani")
	tb.press("start")
	q := tb.conns["Ani"].last.Question
	if q.Text != "" || q.Options[1] != "" || len(q.Options) != 4 || !tb.host.last.Question.Letters {
		t.Errorf("%+v", q)
	}
}

func TestTieBreaks(t *testing.T) {
	for mode, second := range map[string]int{"answer_time": 2, "shared_rank": 1, "number_correct": 1} {
		tb := play(t, `{`+noWarmup+`,"tie_break":"`+mode+`"}`, "Ani", "Budi")
		tb.press("start")
		tb.clock = tb.clock.Add(2 * time.Second)
		tb.pick("Budi", 1, 2)
		tb.clock = tb.clock.Add(2 * time.Second)
		tb.pick("Ani", 1, 2)
		tb.press("close", "reveal")
		if rows := tb.host.last.Host.Leaderboard; rows[1].Rank != second || mode == "answer_time" && rows[0].Name != "Budi" {
			t.Errorf("%s: %+v", mode, rows)
		}
	}
}

func TestReconnectKeepsScoreAndClosingWaits(t *testing.T) {
	tb := play(t, `{`+noWarmup+`}`, "Ani", "Budi")
	tb.press("start")
	tb.pick("Ani", 1, 2)
	tb.hub.Leave(tb.ses["Budi"])
	tb.wait(5 * time.Second)
	tb.phase(question) // Budi may still come back
	tb.wait(4 * time.Second)
	tb.phase(closed)
	tb.press("reveal")

	token := tb.conns["Ani"].token
	old, fresh := tb.conns["Ani"], &fakeConn{}
	s, err := tb.hub.Join(Message{Code: tb.code, Token: token}, fresh)
	if err != nil {
		t.Fatal(err)
	}
	if old.closed != "replaced" || fresh.last.Me.Total != 1000 {
		t.Errorf("closed=%q total=%d", old.closed, fresh.last.Me.Total)
	}
	tb.hub.Leave(tb.ses["Ani"]) // the old window closing must not drop the new one
	if s.player.conn == nil {
		t.Error("the new connection was dropped")
	}
	if _, err := tb.hub.Join(Message{Code: tb.code, Token: "wrong"}, fresh); err != ErrExpired {
		t.Errorf("got %v", err)
	}
}

func TestJoinRules(t *testing.T) {
	tb := play(t, `{"join.late":"blocked","join.max_players":3}`, "Ani")
	for name, want := range map[string]error{"ani": ErrNameTaken, "  ": ErrNameInvalid, strings.Repeat("x", 21): ErrNameInvalid} {
		if err := tb.join(name); err != want {
			t.Errorf("%q: %v", name, err)
		}
	}
	tb.hub.Handle(tb.hostSes, Message{Type: "lock", Locked: true})
	if err := tb.join("Budi"); err != ErrLocked {
		t.Errorf("locked: %v", err)
	}
	tb.hub.Handle(tb.hostSes, Message{Type: "lock"})
	for _, n := range []string{"Budi", "Cici"} {
		if err := tb.join(n); err != nil {
			t.Error(err)
		}
	}
	if err := tb.join("Dodi"); err != ErrGameFull {
		t.Errorf("game full: %v", err)
	}
	tb.hub.Handle(tb.hostSes, Message{Type: "kick", PlayerID: tb.ses["Cici"].player.id})
	if tb.conns["Cici"].closed != "kicked" {
		t.Error("kicked player still connected")
	}
	tb.press("start")
	if err := tb.join("Dodi"); err != ErrLate {
		t.Errorf("late: %v", err)
	}
}

func TestIDNumber(t *testing.T) {
	text := func(s string) *string { return &s }
	const more = `,"join.student_id_label":"NIM","join.student_id_hint":""`
	long := strings.Repeat("9", DefaultLimits.MaxIDLength)
	for name, c := range map[string]struct {
		setting string
		sent    *string
		want    Error // "" when the player joins
		stored  string
	}{
		"off":                     {"off", nil, "", ""},
		"off, sent anyway":        {"off", text("0012"), "", ""},
		"optional, not asked yet": {"optional", nil, ErrIDNeeded, ""},
		"optional, left empty":    {"optional", text(" \u200b"), "", ""},
		"optional, filled":        {"optional", text(" 00A\u0000-12  b\u202e "), "", "00A-12 b"},
		"required, not asked yet": {"required", nil, ErrIDNeeded, ""},
		"required, left empty":    {"required", text("\u200b "), ErrIDMissing, ""},
		"required, longest":       {"required", text(long), "", long},
		"required, too long":      {"required", text(long + "1"), ErrIDTooLong, ""},
		"optional, too long":      {"optional", text(long + "1"), ErrIDTooLong, ""},
	} {
		tb, rec := playRecorded(t, `{"join.student_id":"`+c.setting+`"`+more+`}`)
		conn := &fakeConn{}
		_, err := tb.hub.Join(Message{Code: tb.code, Name: "Ani", StudentID: c.sent}, conn)
		if c.want == "" {
			if err != nil || len(rec.players) != 1 || rec.players[0].StudentID != c.stored {
				t.Errorf("%s: %v, stored %+v, want %q", name, err, rec.players, c.stored)
			}
			continue
		}
		want := AskID{Type: "error", Code: c.want, Required: c.setting == "required", Label: "NIM", Max: DefaultLimits.MaxIDLength}
		var ask *AskID
		if !errors.As(err, &ask) || *ask != want {
			t.Errorf("%s: %+v, want %+v", name, err, want)
		}
		if len(rec.players) != 0 || len(conn.all) != 0 || len(tb.host.last.Host.Players) != 0 {
			t.Errorf("%s: has a seat", name)
		}
	}
}

func TestIDNumberComesAfterTheOtherChecks(t *testing.T) {
	tb := play(t, `{"join.student_id":"required"}`)
	join := func(code, name string) (*fakeConn, error) {
		id, c := "1", &fakeConn{}
		_, err := tb.hub.Join(Message{Code: code, Name: name, StudentID: &id}, c)
		return c, err
	}
	ani, err := join(tb.code, "Ani")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := join(tb.code, "Budi"); err != nil {
		t.Errorf("the same number twice: %v", err)
	}
	for _, c := range []struct {
		m    Message
		want error
	}{{Message{Code: "0", Name: "Cici"}, ErrNotFound}, {Message{Code: tb.code, Name: "ani"}, ErrNameTaken}, {Message{Code: tb.code, Token: "x"}, ErrExpired}, {Message{Code: tb.code, Token: ani.token}, nil}} {
		if _, err := tb.hub.Join(c.m, &fakeConn{}); err != c.want {
			t.Errorf("%+v: %v, want %v", c.m, err, c.want)
		}
	}
	tb.press("start")
	tb.hub.Handle(tb.hostSes, Message{Type: "lock", Locked: true})
	if err := tb.join("Cici"); err != ErrLocked {
		t.Errorf("locked: %v", err)
	}
}

// Nobody but the recorder may ever get an ID number: not the projector, not a phone, also not its own.
func TestIDNumberIsNeverSent(t *testing.T) {
	const number = "NOMOR-RAHASIA-007"
	id := number
	tb, rec := playRecorded(t, `{"join.student_id":"required"}`)
	var all []*fakeConn
	for _, n := range []string{"Ani", "Budi"} {
		c := &fakeConn{}
		s, err := tb.hub.Join(Message{Code: tb.code, Name: n, StudentID: &id}, c)
		if err != nil {
			t.Fatal(err)
		}
		tb.conns[n], tb.ses[n] = c, s
		all = append(all, c)
	}
	long := strings.Repeat(number, 9)
	_, err := tb.hub.Join(Message{Code: tb.code, Name: "Cici", StudentID: &long}, &fakeConn{})
	if raw, _ := json.Marshal(err); err == nil || strings.Contains(string(raw)+err.Error(), number) {
		t.Errorf("the refusal repeats it: %s", raw)
	}
	all = append(all, tb.host)
	tb.press("start", "skip_warmup")
	tb.pick("Ani", 1, 2)
	tb.pick("Budi", 0, 2)
	tb.press("close", "discuss", "revote")
	tb.pick("Ani", 1, 2)
	tb.pick("Budi", 1, 2)
	tb.press("close", "reveal")
	tb.phase(result)
	tb.hub.Beat("http://join.test")
	tb.restart()
	tb.press("resume", "next")
	tb.pick("Ani", 1, 2)
	tb.press("close", "reveal", "next")
	tb.phase(finished)
	all = append(all, tb.host, tb.conns["Ani"], tb.conns["Budi"])
	sent := 0
	for _, c := range all {
		sent += len(c.all)
		if strings.Contains(strings.Join(c.all, "\n"), number) {
			t.Error("an ID number was sent to a screen")
		}
	}
	if sent < 30 || len(rec.players) != 2 || rec.players[1].StudentID != number {
		t.Errorf("not tested: %d messages, stored %+v", sent, rec.players)
	}
}

func TestServerFullAndSeatHold(t *testing.T) {
	tb := play(t, `{}`, "A", "B", "C", "D", "E")
	if err := tb.join("F"); err != ErrServerFull {
		t.Fatalf("got %v", err)
	}
	tb.hub.Leave(tb.ses["A"])
	tb.clock = tb.clock.Add(4 * time.Minute)
	if err := tb.join("F"); err != ErrServerFull {
		t.Error("a held seat was given away")
	}
	tb.clock = tb.clock.Add(2 * time.Minute)
	if err := tb.join("F"); err != nil {
		t.Errorf("seat not released: %v", err)
	}
}

func TestAutoAdvanceWaitsForTeacher(t *testing.T) {
	tb := play(t, `{`+noWarmup+`,"auto_advance":5}`, "Ani")
	tb.press("start", "close", "reveal")
	tb.hub.Leave(tb.hostSes)
	tb.wait(10 * time.Second)
	if g := tb.hostSes.g; g.phase != result {
		t.Fatal("advanced without the teacher")
	}
	tb.hostSes, _ = tb.hub.Host(Message{Code: tb.code, Token: tb.token}, tb.owner, tb.host)
	tb.wait(0)
	tb.phase(question)
	tb.hub.Leave(tb.hostSes)
	tb.wait(31 * time.Minute)
	if tb.conns["Ani"].last.Phase != finished {
		t.Error("abandoned game did not end")
	}
	tb.wait(31 * time.Minute)
	if len(tb.hub.games) != 0 {
		t.Error("finished game was not cleaned up")
	}
}

func TestAddTimeUsesSetting(t *testing.T) {
	tb := play(t, `{`+noWarmup+`,"time_limit":10,"add_time_step":40}`, "Ani")
	tb.press("start", "add_time")
	tb.wait(49 * time.Second)
	tb.phase(question)
	tb.wait(time.Second)
	tb.phase(closed)
}

func TestQuestionOverride(t *testing.T) {
	q := Quiz{Questions: []settings.Question{{Type: "true_false", Text: "x", Options: []string{"Benar", "Salah"}, Correct: 1,
		Settings: settings.Values{"time_limit": json.RawMessage("null"), "confidence.enabled": json.RawMessage("false")}}},
		Settings: settings.Values{"time_limit": json.RawMessage("90"), "warmup.enabled": json.RawMessage("false")}}
	g, err := newGame(q, 0, "1", "t", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if r := g.items[0].rules; r.TimeLimit != nil || r.ConfidenceEnabled || *g.rules.TimeLimit != 90 {
		t.Errorf("%+v", r)
	}
}

func TestRunningUntilFinished(t *testing.T) {
	tb := play(t, `{}`, "Ani")
	want := func(when string, running bool) {
		t.Helper()
		for _, c := range []struct {
			token           string
			host            int64
			running, others bool
		}{{tb.token, tb.owner, running, false}, {tb.token, 6, false, running}, {tb.token, 0, false, running}, {"bad", tb.owner, false, false}, {"bad", 6, false, false}} {
			if got, others := tb.hub.Running(tb.code, c.token, c.host); got != c.running || others != c.others {
				t.Errorf("%s, account %d, right token %v: running %v, others %v", when, c.host, c.token == tb.token, got, others)
			}
		}
		if tb.host.closed != "" {
			t.Errorf("%s: asking closed the teacher's window", when)
		}
	}
	want("open", true)
	tb.press("start")
	want("started", true)
	tb.press("end")
	tb.phase(finished)
	want("finished", false)
}

// The browser of a shared laptop still has the token when the next teacher logs in.
func TestOnlyTheAccountThatOpenedAGameHostsIt(t *testing.T) {
	tb, _ := playRecorded(t, `{}`, "Ani")
	refused := func(when string) {
		t.Helper()
		for _, account := range []int64{6, 0} {
			c := &fakeConn{}
			if _, err := tb.hub.Host(Message{Code: tb.code, Token: tb.token}, account, c); err != ErrNotYours || len(c.all) > 0 {
				t.Errorf("%s: account %d got %v and %v", when, account, err, c.all)
			}
			if _, err := tb.hub.Host(Message{Code: tb.code, Token: "bad"}, account, c); err != ErrExpired {
				t.Errorf("%s: a wrong token of account %d got %v", when, account, err)
			}
		}
		if tb.host.closed != "" {
			t.Errorf("%s: the owner's window was closed: %s", when, tb.host.closed)
		}
	}
	refused("waiting room")
	tb.press("start")
	refused("playing")
	tb.restart() // the owner comes back
	refused("after a restart")
	tb.press("resume", "end")
	tb.phase(finished)
	refused("finished")
}
