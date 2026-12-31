package game

import (
	"slices"
	"strings"
	"time"

	"kuis/internal/settings"
)

// Report is what the teacher gets about one finished game. It holds the correct answers and the ID numbers, so it goes
// only to the account that opened the game, and never into a State.
type Report struct {
	ID       int64             `json:"id"`
	Title    string            `json:"title"`
	OpenedAt time.Time         `json:"opened_at"`
	Changed  []settings.Change `json:"changed"` // the settings of the game that differ from the defaults
	// IDLabel is what the host called the ID number, and empty when the game did not ask for one.
	IDLabel    string           `json:"id_label,omitempty"`
	GradeRound string           `json:"grade_round"`
	Warmup     bool             `json:"warmup"` // one was played, and is not in here
	Total      int              `json:"total"`  // questions in the quiz, without the warm-up
	Letters    bool             `json:"letters"`
	Questions  []QuestionReport `json:"questions"`  // only those that count
	Incomplete bool             `json:"incomplete"` // answers or players may be missing, because they were not stored
	Players    []PlayerReport   `json:"players"`    // about in the order in which they joined; the page sorts them
}

type QuestionReport struct {
	Number     int           `json:"number"` // as shown in the game
	Text       string        `json:"text"`
	Image      string        `json:"image,omitempty"` // its address
	Options    []string      `json:"options"`         // in the order of the projector, like everything else here
	Correct    int           `json:"correct"`
	Multiplier int           `json:"multiplier"`
	Rounds     []RoundReport `json:"rounds"` // two after a revote
	// Secret is set when the class never got to see the correct answer. The page hides it until the teacher asks.
	Secret bool `json:"secret"`
}

type RoundReport struct {
	Counts   []int   `json:"counts"`
	Answered int     `json:"answered"`
	Percent  float64 `json:"percent"` // correct, of those who answered
}

type PlayerReport struct {
	Name      string `json:"name"`
	StudentID string `json:"student_id,omitempty"`
	Correct   int    `json:"correct"` // questions, by report.grade_round
	Blank     int    `json:"blank"`   // questions without an answer in any round
	Points    int    `json:"points"`
	// Marks has one text per question, with one sign per round: + correct, x wrong, - no answer.
	Marks []string `json:"marks"`
}

// NewReport counts a finished game. It rebuilds the game as after a restart, so the points and what counts as correct
// come from the same code as while it was played. images is the start of the addresses of images, or empty when they are off.
func NewReport(s SavedGame, images string) (Report, error) {
	// Settings that a newer version stored must not make an old report unreadable.
	s.Settings = settings.Known(s.Settings)
	s.Items = slices.Clone(s.Items)
	for i := range s.Items {
		s.Items[i].Question.Settings = settings.Known(s.Items[i].Question.Settings)
	}
	g, err := restoreGame(s, s.FinishedAt, Limits{})
	if err != nil {
		return Report{}, err
	}
	g.images = images
	r := Report{
		ID: s.ID, Title: s.Title, OpenedAt: s.OpenedAt, Changed: settings.Changes(s.Settings), GradeRound: g.rules.GradeRound, Incomplete: s.Incomplete,
		Letters: !g.optionsDiffer(), Questions: []QuestionReport{}, Players: make([]PlayerReport, len(g.players)),
	}
	if g.rules.StudentID != "off" {
		r.IDLabel = g.rules.StudentIDLabel
	}
	at := map[*player]*PlayerReport{}
	for i, p := range g.players {
		r.Players[i] = PlayerReport{Name: p.name, Marks: []string{}}
		if r.IDLabel != "" {
			r.Players[i].StudentID = s.Players[i].StudentID
		}
		at[p] = &r.Players[i]
	}
	for _, st := range g.standings() {
		at[st.p].Points = g.shown(st.total)
	}
	for _, it := range g.items {
		if it.warmup {
			r.Warmup = len(it.rounds) > 0
			continue
		}
		r.Total++
		if !g.counts(it) {
			continue
		}
		q := it.report(r.Total)
		q.Image = g.imageOf(it)
		r.Questions = append(r.Questions, q)
		for _, p := range g.players {
			row, marks := at[p], it.marks(p)
			row.Marks = append(row.Marks, marks)
			if it.graded(p, g.rules.GradeRound) {
				row.Correct++
			}
			if strings.Trim(marks, "-") == "" {
				row.Blank++
			}
		}
	}
	return r, nil
}

func (it *item) report(number int) QuestionReport {
	q := QuestionReport{Number: number, Text: it.q.Text, Correct: slices.Index(it.order, it.q.Correct-1), Multiplier: it.rules.Multiplier, Secret: it.rules.RevealCorrect == "never"}
	for _, option := range it.order {
		q.Options = append(q.Options, it.q.Options[option])
	}
	for _, round := range it.rounds {
		percent, answered := it.percentCorrect(round)
		q.Rounds = append(q.Rounds, RoundReport{Counts: it.distribution(round), Answered: answered, Percent: percent})
	}
	return q
}

func (it *item) marks(p *player) string {
	var marks strings.Builder
	for _, round := range it.rounds {
		switch a := round.answers[p]; {
		case a == nil:
			marks.WriteByte('-')
		case it.correct(a):
			marks.WriteByte('+')
		default:
			marks.WriteByte('x')
		}
	}
	return marks.String()
}
