package game

import (
	"slices"
	"time"

	"kuis/internal/settings"
)

// The types below are everything a browser ever receives. The correct answer
// appears only in Reveal, Recap and Key, which are filled after the reveal.

type State struct {
	Type          string        `json:"type"`
	Code          string        `json:"code"`
	Title         string        `json:"title"`
	Uses          []string      `json:"uses,omitempty"` // of the whole quiz: browsers load it in the waiting room
	Phase         phase         `json:"phase"`
	PhaseID       int           `json:"phase_id"`
	Warmup        bool          `json:"warmup"`
	Number        int           `json:"number"`
	Total         int           `json:"total"`
	Round         int           `json:"round"`
	RemainingMS   *int64        `json:"remaining_ms"`
	Question      *QuestionView `json:"question,omitempty"`
	Levels        []LevelView   `json:"levels,omitempty"`
	RevoteScoring string        `json:"revote_scoring,omitempty"`
	Prompt        string        `json:"prompt,omitempty"`
	Reveal        *Reveal       `json:"reveal,omitempty"`
	Me            *PlayerView   `json:"me,omitempty"`
	Host          *HostView     `json:"host,omitempty"`
}

type QuestionView struct {
	Text       string   `json:"text"`            // empty when question_on_phone is off
	Image      string   `json:"image,omitempty"` // its address, under the same rule
	Options    []string `json:"options"`
	Letters    bool     `json:"letters"`
	Multiplier int      `json:"multiplier"`
}

type LevelView struct {
	settings.Level
	Range settings.Range `json:"range"`
}

type Reveal struct {
	Correct     *int   `json:"correct"` // display position; nil while secret
	Explanation string `json:"explanation"`
}

type AnswerView struct {
	Option int  `json:"option"`
	Level  int  `json:"level"`
	Locked bool `json:"locked"`
	Saved  bool `json:"saved"` // the phone says so only when this is true
}

type PlayerView struct {
	Name   string       `json:"name"`
	Total  int          `json:"total"`
	Rank   *int         `json:"rank"`
	Of     int          `json:"of"`
	Answer *AnswerView  `json:"answer"`
	Points *int         `json:"points"`           // this question, once revealed
	Rounds []int        `json:"rounds,omitempty"` // points per round of a revoted question
	Right  *bool        `json:"right"`
	Recap  []RecapEntry `json:"recap,omitempty"`
}

type RecapEntry struct {
	Number  int    `json:"number"`
	Text    string `json:"text"` // shortened when the quiz is very long
	Image   string `json:"image,omitempty"`
	Answer  string `json:"answer"`
	Level   string `json:"level"`
	Sure    bool   `json:"sure"` // answered at the highest level
	Correct string `json:"correct"`
	Right   *bool  `json:"right"`
	Points  *int   `json:"points"`
}

type HostView struct {
	Claim          int64        `json:"claim"` // the window with the highest number has the game
	Locked         bool         `json:"locked"`
	Players        []SeatView   `json:"players"`
	Answered       int          `json:"answered"`
	CanDiscuss     bool         `json:"can_discuss"`
	SuggestDiscuss bool         `json:"suggest_discuss"`
	AddTimeStep    int          `json:"add_time_step"`
	AutoAdvance    bool         `json:"auto_advance"`
	Last           bool         `json:"last"`
	NextImage      string       `json:"next_image,omitempty"`    // never sent to phones: see nextImage
	Distributions  [][]int      `json:"distributions,omitempty"` // per round, by display position
	Leaderboard    []ScoreRow   `json:"leaderboard,omitempty"`
	Podium         []ScoreRow   `json:"podium,omitempty"`
	Key            []RecapEntry `json:"key,omitempty"`
	Report         int64        `json:"report,omitempty"` // on the final screen, the number of its report; none without a database
}

type SeatView struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Connected bool   `json:"connected"`
	Answered  bool   `json:"answered"`
}

type ScoreRow struct {
	Rank   int    `json:"rank"`
	Name   string `json:"name"`
	Total  int    `json:"total"`
	Gained int    `json:"gained"`
}

// imageOf is the address of the image of a question. Whoever has it can see the image, so it goes out with the question and not before.
func (g *Game) imageOf(it *item) string {
	if g.images == "" || it.q.Image == "" {
		return ""
	}
	return g.images + it.q.Image
}

// nextImage lets the teacher's laptop load the image of the next question early, so it is on the projector at once. A phone
// does not get it: its owner could look at a coming question.
func (g *Game) nextImage() string {
	from := g.at + 1
	if g.phase == lobby || g.phase == paused {
		from = g.at
	}
	for _, it := range g.items[min(from, len(g.items)):] {
		if !it.warmup {
			return g.imageOf(it)
		}
	}
	return ""
}

func (g *Game) remaining(now time.Time) *int64 {
	if g.deadline.IsZero() {
		return nil
	}
	ms := max(0, g.deadline.Sub(now).Milliseconds())
	return &ms
}

func (g *Game) baseState(p *player, now time.Time) State {
	s := State{
		Type: "state", Code: g.code, Title: g.title, Uses: g.uses, Phase: g.phase, PhaseID: g.phaseID,
		RemainingMS: g.remaining(now),
	}
	number := 0
	for i, it := range g.items {
		if !it.warmup {
			s.Total++
			if i <= g.at {
				number++
			}
		}
	}
	if g.phase == lobby || g.phase == finished {
		return s
	}
	it := g.current()
	s.Warmup, s.Number, s.Round = it.warmup, number, len(it.rounds)
	if g.phase == paused { // the question comes back when the clock runs again
		return s
	}
	order := g.orderFor(it, p)
	q := &QuestionView{
		Text: it.q.Text, Options: make([]string, len(order)),
		Letters: p != nil || !g.optionsDiffer(), Multiplier: it.rules.Multiplier,
	}
	onScreen := p == nil || g.rules.QuestionOnPhone
	for pos, option := range order {
		if onScreen {
			q.Options[pos] = it.q.Options[option]
		}
	}
	if !onScreen {
		q.Text = ""
	} else {
		q.Image = g.imageOf(it)
	}
	s.Question = q
	if it.rules.ConfidenceEnabled {
		ranges := settings.BestRanges(it.rules.ConfidenceLevels)
		for i, l := range it.rules.ConfidenceLevels {
			if it.rules.Multiplier > 1 {
				l.Correct *= it.rules.Multiplier
				l.Wrong *= it.rules.Multiplier
			}
			s.Levels = append(s.Levels, LevelView{Level: l, Range: ranges[i]})
		}
	}
	if g.phase == discussion {
		s.Prompt = it.rules.DiscussionPrompt
	}
	if g.phase == discussion || s.Round == 2 {
		s.RevoteScoring = it.rules.RevoteScoring
	}
	if g.phase == result {
		s.Reveal = &Reveal{}
		if it.rules.RevealCorrect == "after_each" {
			pos := slices.Index(order, it.q.Correct-1)
			s.Reveal.Correct = &pos
			if it.rules.RevealExplanation {
				s.Reveal.Explanation = it.q.Explanation
			}
		}
	}
	return s
}

func (g *Game) playerState(p *player, now time.Time) State {
	s := g.baseState(p, now)
	me := &PlayerView{Name: p.name, Of: len(g.players)}
	s.Me = me
	for _, st := range g.standings() {
		if st.p == p {
			me.Total = g.shown(st.total)
			if g.rules.PhoneShowRank {
				me.Rank = &st.rank
			}
		}
	}
	switch g.phase {
	case lobby, paused:
	case finished:
		me.Recap = g.recap(p)
	default:
		it := g.current()
		if a := it.lastAnswer(p); a != nil {
			me.Answer = &AnswerView{Option: slices.Index(g.orderFor(it, p), a.option), Level: a.level, Locked: a.locked, Saved: a.saved}
		}
		if s.Reveal != nil && s.Reveal.Correct != nil {
			points, right := it.points(p), it.correct(it.lastAnswer(p))
			me.Points, me.Right = &points, &right
			if len(it.rounds) > 1 {
				for _, r := range it.rounds {
					me.Rounds = append(me.Rounds, it.roundPoints(r, p))
				}
			}
		}
	}
	return s
}

func (g *Game) recap(p *player) []RecapEntry {
	entries := []RecapEntry{}
	number := 0
	for _, it := range g.items {
		if it.warmup {
			continue
		}
		number++
		if !it.revealed {
			continue
		}
		if it.recapText == "" {
			g.fillRecapTexts()
		}
		e := RecapEntry{Number: number, Text: it.recapText, Image: g.imageOf(it)}
		a := it.lastAnswer(p)
		if a != nil {
			e.Answer = it.q.Options[a.option]
			if it.rules.ConfidenceEnabled {
				e.Level = it.rules.ConfidenceLevels[a.level].Label
				e.Sure = a.level == len(it.rules.ConfidenceLevels)-1
			}
		}
		if it.rules.RevealCorrect != "never" {
			points, right := it.points(p), it.correct(a)
			e.Correct, e.Points, e.Right = it.q.Options[it.q.Correct-1], &points, &right
		}
		entries = append(entries, e)
	}
	return entries
}

func (g *Game) hostState(now time.Time) State {
	s := g.baseState(nil, now)
	h := &HostView{
		Claim: g.claim, Locked: g.locked, Players: []SeatView{}, CanDiscuss: g.phase == closed && g.canDiscuss(),
		SuggestDiscuss: g.phase == closed && g.suggestDiscuss(), AddTimeStep: g.rules.AddTimeStep,
		AutoAdvance: g.rules.AutoAdvance != nil, Last: g.at == len(g.items)-1,
	}
	s.Host = h
	for _, p := range g.players {
		seat := SeatView{ID: p.id, Name: p.name, Connected: p.conn != nil}
		if g.answering() {
			a := g.currentRound().answers[p]
			seat.Answered = a != nil && a.locked
		}
		h.Players = append(h.Players, seat)
	}
	if g.phase == finished {
		g.fillFinish(h)
		return s
	}
	h.NextImage = g.nextImage()
	if g.phase == lobby || g.phase == paused {
		return s
	}
	it := g.current()
	if g.answering() {
		h.Answered = g.lockedCount()
	}
	// The first round stays hidden until the result, so nobody follows the crowd.
	show := g.phase == result || g.phase == closed && s.Round == 2 ||
		g.phase == discussion && it.rules.ShowDistribution
	if show {
		for _, r := range it.rounds {
			h.Distributions = append(h.Distributions, it.distribution(r))
		}
	}
	if g.phase == result && g.counts(it) && g.rules.LeaderboardShow == "after_each" {
		h.Leaderboard = g.scoreRows(g.rules.LeaderboardSize, it)
	}
	return s
}

func (g *Game) fillFinish(h *HostView) {
	if g.played() {
		h.Report = g.id
	}
	if g.rules.PodiumEnabled {
		h.Podium = g.scoreRows(3, nil)
	}
	if g.rules.LeaderboardShow != "never" {
		h.Leaderboard = g.scoreRows(g.rules.LeaderboardSize, nil)
	}
	number := 0
	for _, it := range g.items {
		if it.warmup {
			continue
		}
		number++
		if it.revealed && it.rules.RevealCorrect == "at_end" {
			h.Key = append(h.Key, RecapEntry{Number: number, Text: it.q.Text, Image: g.imageOf(it), Correct: it.q.Options[it.q.Correct-1]})
		}
	}
}

func (g *Game) scoreRows(size int, gainedOn *item) []ScoreRow {
	rows := []ScoreRow{}
	for _, st := range g.standings() {
		if len(rows) == size {
			break
		}
		row := ScoreRow{Rank: st.rank, Name: st.p.name, Total: g.shown(st.total)}
		if gainedOn != nil {
			row.Gained = gainedOn.points(st.p)
		}
		rows = append(rows, row)
	}
	return rows
}
