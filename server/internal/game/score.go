package game

import (
	"math"
	"slices"
	"time"

	"kuis/internal/settings"
)

type answer struct {
	option int // index in the question's own order
	level  int // index into confidence.levels
	locked bool
	saved  bool // stored, so the phone may say so
	took   time.Duration
}

type round struct {
	answers map[*player]*answer
	limit   time.Duration // 0 means no limit
	elapsed time.Duration // set when the round closes
}

// item is one question as played in one game.
type item struct {
	q        settings.Question
	rules    settings.Rules
	warmup   bool
	order    []int // display position -> option index, for the projector
	rounds   []*round
	revealed bool // reached the result; only then does it count

	recapText string // q.Text for the recap on phones, filled when it is first needed
}

func (it *item) correct(a *answer) bool { return a != nil && a.option == it.q.Correct-1 }

// roundPoints scores one answer before the multiplier.
func (it *item) roundPoints(r *round, p *player) int {
	a := r.answers[p]
	if a == nil || !a.locked {
		return 0
	}
	ok := it.correct(a)
	right, wrong := it.rules.PointsCorrect, it.rules.PointsWrong
	if it.rules.ConfidenceEnabled {
		right, wrong = it.rules.ConfidenceLevels[a.level].Correct, it.rules.ConfidenceLevels[a.level].Wrong
	}
	if !ok {
		return wrong
	}
	if r.limit > 0 {
		left := max(0, 1-a.took.Seconds()/r.limit.Seconds())
		right += int(math.Round(float64(it.rules.SpeedBonusMax) * left))
	}
	return right
}

// points scores the whole question, applying the revote rule and multiplier.
func (it *item) points(p *player) int {
	if len(it.rounds) == 0 {
		return 0
	}
	first := it.roundPoints(it.rounds[0], p)
	total := first
	if len(it.rounds) > 1 {
		second := it.roundPoints(it.rounds[1], p)
		switch it.rules.RevoteScoring {
		case "half_half":
			total = int(math.Round(float64(first+second) / 2))
		case "last":
			total = second
		case "first":
			total = first
		case "unscored":
			total = 0
		}
	}
	return total * it.rules.Multiplier
}

// lastAnswer is the answer from the latest round.
func (it *item) lastAnswer(p *player) *answer {
	if len(it.rounds) == 0 {
		return nil
	}
	return it.rounds[len(it.rounds)-1].answers[p]
}

// graded reports whether a question counts as correct for a player in the report. It never changes points. Whoever did
// not answer in the round that counts is not correct.
func (it *item) graded(p *player, gradeRound string) bool {
	switch gradeRound {
	case "first":
		return len(it.rounds) > 0 && it.correct(it.rounds[0].answers[p])
	case "best":
		return slices.ContainsFunc(it.rounds, func(r *round) bool { return it.correct(r.answers[p]) })
	}
	return it.correct(it.lastAnswer(p))
}

// distribution counts the answers of a round, by display position on the projector.
func (it *item) distribution(r *round) []int {
	counts := make([]int, len(it.order))
	for _, a := range r.answers {
		counts[slices.Index(it.order, a.option)]++
	}
	return counts
}

// percentCorrect covers only players who answered in the round.
func (it *item) percentCorrect(r *round) (percent float64, answered int) {
	right := 0
	for _, a := range r.answers {
		answered++
		if it.correct(a) {
			right++
		}
	}
	if answered == 0 {
		return 0, 0
	}
	return 100 * float64(right) / float64(answered), answered
}

type standing struct {
	p      *player
	rank   int
	total  int
	took   time.Duration
	nRight int
}

// counts reports whether an item's points may be shown yet. Points of a
// question whose answer is still secret would give that answer away.
func (g *Game) counts(it *item) bool {
	return !it.warmup && it.revealed && (g.phase == finished || it.rules.RevealCorrect == "after_each")
}

func (g *Game) standings() []standing {
	list := make([]standing, 0, len(g.players))
	for _, p := range g.players {
		s := standing{p: p}
		for _, it := range g.items {
			if !g.counts(it) {
				continue
			}
			s.total += it.points(p)
			for _, r := range it.rounds {
				if a := r.answers[p]; a != nil {
					s.took += a.took
				} else {
					s.took += r.elapsed
				}
			}
			if it.correct(it.lastAnswer(p)) {
				s.nRight++
			}
		}
		list = append(list, s)
	}
	cmp := func(a, b standing) int {
		if a.total != b.total {
			return b.total - a.total
		}
		switch g.rules.TieBreak {
		case "answer_time":
			return int(a.took.Milliseconds() - b.took.Milliseconds())
		case "number_correct":
			return b.nRight - a.nRight
		}
		return 0
	}
	slices.SortStableFunc(list, cmp)
	for i := range list {
		list[i].rank = i + 1
		if i > 0 && cmp(list[i-1], list[i]) == 0 {
			list[i].rank = list[i-1].rank
		}
	}
	return list
}

func (g *Game) shown(total int) int {
	if g.rules.FloorAtZero {
		return max(0, total)
	}
	return total
}
