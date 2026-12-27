package game

import (
	"context"
	"crypto/sha256"
	"time"

	"kuis/internal/settings"
)

// Recorder keeps a copy of every game outside this process. Only CreateGame and
// LoadGames may wait. The other methods are called while the hub is locked, so they must only
// queue the work; what they are told about one player is stored in that order.
type Recorder interface {
	CreateGame(ctx context.Context, g GameRecord) (id int64, err error)
	// LoadGames returns the games that have not finished, or only after the given
	// time, oldest first.
	LoadGames(ctx context.Context, finishedAfter time.Time) ([]SavedGame, error)
	AddPlayer(game int64, p PlayerRecord)
	RemovePlayer(game int64, player string)
	// AddAnswer calls saved, from another goroutine, once the answer is stored.
	AddAnswer(game int64, a AnswerRecord, saved func())
	// SetScore is the last thing about a player. A finished game without it may miss answers.
	SetScore(game int64, player string, score int)
	SetProgress(game int64, p ProgressRecord)
}

type GameRecord struct {
	Quiz          Quiz
	Host          int64 // user id; 0 when login is off
	Code          string
	HostTokenHash []byte
	Rules         settings.Rules
	Items         []ItemRecord
}

// ItemRecord is a question as played in one game.
type ItemRecord struct {
	Question settings.Question `json:"question"`
	Warmup   bool              `json:"warmup"`
	Order    []int             `json:"order"` // display position -> option index
}

// SavedGame is everything that is known about a game after a restart.
type SavedGame struct {
	ID            int64
	Title         string
	Code          string
	Host          int64 // as in GameRecord; also 0 when the account was deleted
	HostTokenHash []byte
	Settings      settings.Values // resolved when the game was opened
	Items         []ItemRecord
	Progress      ProgressRecord
	OpenedAt      time.Time
	FinishedAt    time.Time     // zero while the game runs
	Idle          time.Duration // since the last button, player, or answer that was stored
	Players       []PlayerRecord
	Answers       []AnswerRecord // Points is not filled; the game computes them
	Incomplete    bool           // only for the report: answers or players may be missing
}

type PlayerRecord struct {
	ID        string
	TokenHash []byte
	Name      string
	StudentID string // only on its way to the database and to the report: LoadGames leaves it out, because no game needs it
}

type AnswerRecord struct {
	PlayerID    string
	Item, Round int
	Option      int  // index in the question's own order
	Level       *int // nil without betting
	Took        time.Duration
	Points      int // this round alone, before the revote rule and multiplier
}

type ProgressRecord struct {
	Phase    string
	Item     int
	Locked   bool
	Finished bool
	Items    []ItemProgress
}

type ItemProgress struct {
	Revealed bool            `json:"revealed"`
	Rounds   []RoundProgress `json:"rounds"`
}

type RoundProgress struct {
	LimitMS   int64 `json:"limit_ms"` // 0 means no limit
	ElapsedMS int64 `json:"elapsed_ms"`
}

// hash keeps tokens out of the database: whoever reads it cannot take over a seat.
func hash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func (g *Game) record(quiz Quiz) GameRecord {
	r := GameRecord{Quiz: quiz, Host: g.owner, Code: g.code, HostTokenHash: g.hostTokenHash, Rules: g.rules}
	for _, it := range g.items {
		r.Items = append(r.Items, ItemRecord{Question: it.q, Warmup: it.warmup, Order: it.order})
	}
	return r
}

// recordAnswer stores a locked answer of the current round. Without a recorder
// there is nothing to wait for.
func (g *Game) recordAnswer(p *player, a *answer) {
	if g.rec == nil {
		a.saved = true
		return
	}
	it := g.current()
	r := AnswerRecord{
		PlayerID: p.id, Item: g.at, Round: len(it.rounds) - 1,
		Option: a.option, Took: a.took, Points: it.roundPoints(g.currentRound(), p),
	}
	if it.rules.ConfidenceEnabled {
		level := a.level
		r.Level = &level
	}
	g.rec.AddAnswer(g.id, r, func() { g.onSaved(p, a) })
}

func (g *Game) recordProgress() {
	if g.rec == nil {
		return
	}
	at := g.phase
	if at == paused {
		at = g.resumeTo // the pause itself is not progress: a second restart pauses again
	}
	r := ProgressRecord{
		Phase: string(at), Item: g.at, Locked: g.locked, Finished: g.phase == finished,
		Items: make([]ItemProgress, len(g.items)),
	}
	for i, it := range g.items {
		r.Items[i] = ItemProgress{Revealed: it.revealed, Rounds: []RoundProgress{}}
		for _, round := range it.rounds {
			r.Items[i].Rounds = append(r.Items[i].Rounds, RoundProgress{
				LimitMS: round.limit.Milliseconds(), ElapsedMS: round.elapsed.Milliseconds(),
			})
		}
	}
	g.rec.SetProgress(g.id, r)
}

func (g *Game) recordScores() {
	if g.rec == nil {
		return
	}
	for _, s := range g.standings() {
		g.rec.SetScore(g.id, s.p.id, s.total)
	}
}
