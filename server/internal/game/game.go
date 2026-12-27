// Package game runs live games. The server alone decides time, score and state;
// clients only display the snapshots built in view.go.
package game

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"time"

	"kuis/internal/settings"
)

type phase string

const (
	lobby      phase = "lobby"
	question   phase = "question"
	closed     phase = "closed"
	discussion phase = "discussion"
	revote     phase = "revote"
	result     phase = "result"
	finished   phase = "finished"
	paused     phase = "paused" // after a restart, until the teacher resumes
)

// Quiz is content plus the settings that differ from the defaults.
type Quiz struct {
	ID        int64               `json:"-"` // of a quiz made in the app; 0 for a file
	Source    string              `json:"-"` // the file it came from
	Title     string              `json:"title"`
	Settings  settings.Values     `json:"settings"`
	Questions []settings.Question `json:"questions"`
}

// ParseQuiz reads and validates a quiz file.
func ParseQuiz(raw []byte) (Quiz, error) {
	var q Quiz
	if err := json.Unmarshal(raw, &q); err != nil {
		return q, err
	}
	for i := range q.Questions {
		q.Questions[i].Image = "" // a file cannot bring its images along, and a copy of it could not be stored
	}
	return q, q.Check()
}

// Check reports what keeps a quiz from being played.
func (q Quiz) Check() error {
	if len(q.Questions) == 0 {
		return fmt.Errorf("quiz has no questions")
	}
	if _, err := settings.Resolve(q.Settings); err != nil {
		return err
	}
	for i, question := range q.Questions {
		if err := question.Check(); err != nil {
			return fmt.Errorf("question %d: %w", i+1, err)
		}
		if _, err := settings.Resolve(q.Settings, question.Settings); err != nil {
			return fmt.Errorf("question %d: %w", i+1, err)
		}
	}
	return nil
}

// Conn delivers messages to one browser. Neither method may block.
type Conn interface {
	Send(v any)
	Close(reason string)
}

type player struct {
	id, name  string
	tokenHash []byte
	conn      Conn
	lastSeen  time.Time // when conn was lost
	missing   bool      // has not come back since the server restarted
	orders    map[*item][]int
}

// Game is guarded by the Hub's mutex.
type Game struct {
	code          string
	owner         int64 // account that opened it; 0 when login was off
	hostTokenHash []byte
	title         string
	rules         settings.Rules
	items         []*item
	uses          []string // what the texts need: see uses.go
	at            int      // index into items
	players       []*player
	locked        bool

	phase      phase
	phaseID    int   // changes with every phase, so late clicks can be ignored
	resumeTo   phase // where a paused game continues
	openedAt   time.Time
	deadline   time.Time // zero means no deadline
	limit      time.Duration
	finishedAt time.Time

	host         Conn
	hostLastSeen time.Time
	claim        int64 // rises each time a teacher's window is accepted

	rec     Recorder // nil keeps the game in memory only
	id      int64    // the recorder's id
	onSaved func(*player, *answer)
}

func newGame(quiz Quiz, owner int64, code, token string, now time.Time) (*Game, error) {
	rules, err := settings.Resolve(quiz.Settings)
	if err != nil {
		return nil, err
	}
	g := &Game{code: code, owner: owner, hostTokenHash: hash(token), title: quiz.Title, rules: rules, phase: lobby, hostLastSeen: now}
	if rules.WarmupEnabled {
		g.items = append(g.items, &item{q: rules.WarmupQuestion, rules: warmupRules(rules), warmup: true})
	}
	questions := slices.Clone(quiz.Questions)
	if rules.ShuffleQuestions {
		rand.Shuffle(len(questions), func(i, j int) { questions[i], questions[j] = questions[j], questions[i] })
	}
	for _, q := range questions {
		r, err := settings.Resolve(quiz.Settings, q.Settings)
		if err != nil {
			return nil, err
		}
		g.items = append(g.items, &item{q: q, rules: r})
	}
	for _, it := range g.items {
		it.order = make([]int, len(it.q.Options))
		for i := range it.order {
			it.order[i] = i
		}
		if g.rules.ShuffleOptions == "same_for_all" || g.rules.ShuffleOptions == "per_player" && !g.rules.QuestionOnPhone {
			it.order = shuffled(it)
		}
	}
	g.uses = usesOf(g.items)
	return g, nil
}

func warmupRules(r settings.Rules) settings.Rules {
	r.Multiplier = 1 // only used to show what the answer would have earned
	r.DiscussionEnabled = false
	r.RevealCorrect = "after_each"
	return r
}

func shuffled(it *item) []int {
	if it.q.Type == "true_false" {
		return slices.Clone(it.order)
	}
	return rand.Perm(len(it.q.Options))
}

// optionsDiffer is true when every phone has its own option order. Without the
// text on the phone, players need the projector's letters, so the order is shared.
func (g *Game) optionsDiffer() bool {
	return g.rules.ShuffleOptions == "per_player" && g.rules.QuestionOnPhone
}

func (g *Game) orderFor(it *item, p *player) []int {
	if p == nil || !g.optionsDiffer() {
		return it.order
	}
	if p.orders[it] == nil {
		p.orders[it] = shuffled(it)
	}
	return p.orders[it]
}

func (g *Game) current() *item { return g.items[g.at] }

func (g *Game) currentRound() *round {
	rounds := g.current().rounds
	return rounds[len(rounds)-1]
}

func (g *Game) answering() bool { return g.phase == question || g.phase == revote }

func (g *Game) enter(p phase, now time.Time, seconds *int) {
	g.phase = p
	g.phaseID++
	g.openedAt = now
	g.deadline = time.Time{}
	g.limit = 0
	g.startClock(duration(seconds), now)
}

// startClock sets the deadline; 0 means that there is none.
func (g *Game) startClock(limit time.Duration, now time.Time) {
	if limit > 0 {
		g.limit, g.deadline = limit, now.Add(limit)
	}
}

func duration(seconds *int) time.Duration {
	if seconds == nil {
		return 0
	}
	return time.Duration(*seconds) * time.Second
}

// timeLimit is the time to answer in the first vote or the revote.
func (it *item) timeLimit(p phase) time.Duration {
	if p == revote && it.rules.RevoteTimeLimit != nil {
		return duration(it.rules.RevoteTimeLimit)
	}
	return duration(it.rules.TimeLimit)
}

func (g *Game) open(p phase, now time.Time) {
	it := g.current()
	g.enter(p, now, nil)
	g.startClock(it.timeLimit(p), now)
	for _, p := range g.players {
		p.missing = false // waited for only in the question that was interrupted
	}
	it.rounds = append(it.rounds, &round{answers: map[*player]*answer{}, limit: g.limit})
}

// sinceOpened uses whole milliseconds, as the recorder does, so that a game
// continued after a restart has exactly the same scores.
func (g *Game) sinceOpened(now time.Time) time.Duration {
	return now.Sub(g.openedAt).Truncate(time.Millisecond)
}

func (g *Game) closeRound(now time.Time) {
	r := g.currentRound()
	r.elapsed = g.sinceOpened(now)
	for p, a := range r.answers {
		if a.locked {
			continue
		}
		if g.current().rules.ConfidenceOnTimeout == "discard" {
			delete(r.answers, p)
			continue
		}
		a.level, a.locked, a.took = 0, true, r.elapsed
		g.recordAnswer(p, a)
	}
	g.enter(closed, now, nil)
}

func (g *Game) finish(now time.Time) {
	g.enter(finished, now, nil)
	g.finishedAt = now
	g.recordScores()
}

func (g *Game) next(now time.Time) {
	if g.at+1 >= len(g.items) {
		g.finish(now)
		return
	}
	g.at++
	g.open(question, now)
}

func (g *Game) canDiscuss() bool {
	it := g.current()
	return g.phase == closed && len(it.rounds) == 1 && it.rules.DiscussionEnabled
}

func (g *Game) suggestDiscuss() bool {
	if !g.canDiscuss() {
		return false
	}
	percent, answered := g.current().percentCorrect(g.currentRound())
	return answered > 0 && percent >= float64(g.rules.SuggestMin) && percent <= float64(g.rules.SuggestMax)
}

// command runs a teacher's button. It reports whether anything changed.
func (g *Game) command(m Message, now time.Time) bool {
	switch m.Type {
	case "lock":
		g.locked = m.Locked
		return true
	case "kick":
		i := slices.IndexFunc(g.players, func(p *player) bool { return p.id == m.PlayerID })
		if i < 0 {
			return false
		}
		p := g.players[i]
		g.players = slices.Delete(g.players, i, i+1)
		for _, it := range g.items {
			for _, r := range it.rounds {
				delete(r.answers, p)
			}
		}
		if g.rec != nil {
			g.rec.RemovePlayer(g.id, p.id)
		}
		if p.conn != nil {
			p.conn.Close("kicked")
		}
		return true
	case "end":
		if g.phase == finished {
			return false
		}
		g.finish(now)
		return true
	}
	if m.PhaseID != g.phaseID {
		return false
	}
	switch {
	case m.Type == "start" && g.phase == lobby && len(g.players) > 0:
		g.open(question, now)
	case m.Type == "resume" && g.phase == paused:
		g.resume(now)
	case m.Type == "skip_warmup" && g.phase != lobby && g.phase != finished && g.phase != paused && g.current().warmup:
		g.next(now)
	case m.Type == "close" && g.answering():
		g.closeRound(now)
	case m.Type == "add_time" && !g.deadline.IsZero() && (g.answering() || g.phase == discussion):
		step := time.Duration(g.rules.AddTimeStep) * time.Second
		if g.deadline.Before(now) { // a discussion that already ran out
			g.deadline = now
		}
		g.deadline = g.deadline.Add(step)
		g.limit += step
	case m.Type == "discuss" && g.canDiscuss():
		g.enter(discussion, now, g.current().rules.DiscussionDuration)
	case m.Type == "revote" && g.phase == discussion:
		g.open(revote, now)
	case m.Type == "reveal" && g.phase == closed:
		g.current().revealed = true
		g.enter(result, now, g.rules.AutoAdvance)
	case m.Type == "next" && g.phase == result:
		g.next(now)
	default:
		return false
	}
	return true
}

// answer records a choice. Without a confidence level it is only a draft, which
// counts if time runs out. A locked answer never changes.
func (g *Game) answer(p *player, m Message, now time.Time) bool {
	if !g.answering() || m.PhaseID != g.phaseID || !g.deadline.IsZero() && now.After(g.deadline) {
		return false
	}
	it, r := g.current(), g.currentRound()
	order := g.orderFor(it, p)
	if m.Option < 0 || m.Option >= len(order) {
		return false
	}
	if a := r.answers[p]; a != nil && a.locked {
		return false
	}
	a := &answer{option: order[m.Option], took: g.sinceOpened(now)}
	if !it.rules.ConfidenceEnabled {
		a.locked = true
	} else if m.Level != nil {
		if *m.Level < 0 || *m.Level >= len(it.rules.ConfidenceLevels) {
			return false
		}
		a.level, a.locked = *m.Level, true
	}
	r.answers[p] = a
	if a.locked {
		g.recordAnswer(p, a)
	}
	return true
}

func (g *Game) lockedCount() int {
	n := 0
	for _, a := range g.currentRound().answers {
		if a.locked {
			n++
		}
	}
	return n
}

// allAnswered waits a moment for phones that just dropped off the Wi-Fi, and
// until time runs out for those that a server restart cut off.
func (g *Game) allAnswered(now time.Time, grace time.Duration) bool {
	answers := g.currentRound().answers
	for _, p := range g.players {
		if a := answers[p]; a != nil && a.locked {
			continue
		}
		if p.conn != nil || p.missing || now.Sub(p.lastSeen) < grace {
			return false
		}
	}
	return g.lockedCount() > 0
}

// tick applies everything that happens because time passed.
func (g *Game) tick(now time.Time, l Limits) bool {
	due := !g.deadline.IsZero() && !now.Before(g.deadline)
	switch {
	case g.phase == finished:
		return false
	case g.host == nil && now.Sub(g.hostLastSeen) >= l.HostHold:
		g.finish(now)
	case g.answering() && (due || g.rules.CloseWhenAllAnswered && g.allAnswered(now, l.ReconnectGrace)):
		g.closeRound(now)
	case g.phase == result && due && g.host != nil:
		g.next(now)
	default:
		return false
	}
	return true
}
