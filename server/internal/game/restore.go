package game

import (
	"context"
	"fmt"
	"log"
	"slices"
	"time"

	"kuis/internal/settings"
)

// Restore opens the recorded games again after a restart and returns how many.
// A game that was left long ago is finished first, so that its scores are kept.
// Call it before browsers can connect.
func (h *Hub) Restore(ctx context.Context) (int, error) {
	if h.rec == nil {
		return 0, nil
	}
	saved, err := h.rec.LoadGames(ctx, h.now().Add(-h.limits.KeepFinished))
	if err != nil {
		return 0, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	slices.Reverse(saved) // when a code was used twice, the newest game keeps it
	n := 0
	for _, s := range saved {
		g, err := restoreGame(s, h.now(), h.limits)
		if err != nil {
			log.Printf("game %d is not opened again: %v", s.ID, err)
			continue
		}
		g.images = h.images
		h.keepRecording(g)
		// A finished game without scores stays so: the server stopped before everything was stored, and answers may
		// be missing. New scores would hide that from its report.
		if g.phase != finished && s.Idle >= h.limits.ResumeWithin {
			g.finish(h.now())
			g.recordProgress()
		}
		if g.phase == finished && !g.played() {
			continue // a waiting room that was closed has nothing to show
		}
		if h.games[s.Code] != nil {
			log.Printf("game %d is not opened again: a newer game uses its code", s.ID)
			continue
		}
		h.games[s.Code] = g
		n++
	}
	return n, nil
}

// restoreGame rebuilds a game. One that was being played is paused, because the
// class is not looking at it now. Drafts were never recorded and are gone.
func restoreGame(s SavedGame, now time.Time, l Limits) (*Game, error) {
	rules, err := settings.Resolve(s.Settings)
	if err != nil {
		return nil, err
	}
	g := &Game{
		id: s.ID, code: s.Code, owner: s.Host, hostTokenHash: s.HostTokenHash, title: s.Title, rules: rules,
		at: s.Progress.Item, locked: s.Progress.Locked, phase: phase(s.Progress.Phase),
		// Higher than any number from before the restart, so an old click cannot fit.
		phaseID: int(now.UnixMilli()), hostLastSeen: now, finishedAt: s.FinishedAt,
	}
	for i, rec := range s.Items {
		if err := rec.Question.Check(); err != nil {
			return nil, fmt.Errorf("question %d: %w", i, err)
		}
		if !isOrder(rec.Order, len(rec.Question.Options)) {
			return nil, fmt.Errorf("question %d: wrong option order", i)
		}
		it := &item{q: rec.Question, warmup: rec.Warmup, order: rec.Order}
		if rec.Warmup {
			it.rules = warmupRules(rules)
		} else if it.rules, err = settings.Resolve(s.Settings, rec.Question.Settings); err != nil {
			return nil, fmt.Errorf("question %d: %w", i, err)
		}
		if i < len(s.Progress.Items) {
			p := s.Progress.Items[i]
			it.revealed = p.Revealed
			for _, r := range p.Rounds {
				it.rounds = append(it.rounds, &round{
					answers: map[*player]*answer{},
					limit:   time.Duration(r.LimitMS) * time.Millisecond,
					elapsed: time.Duration(r.ElapsedMS) * time.Millisecond,
				})
			}
		}
		g.items = append(g.items, it)
	}
	g.uses = usesOf(g.items)
	// The class of a recent game is on its way back and keeps its seats. An older
	// game must not take them from a new class.
	lastSeen := now
	if s.Idle >= l.HostHold {
		lastSeen = now.Add(-s.Idle)
	}
	players := map[string]*player{}
	for _, rec := range s.Players {
		p := &player{id: rec.ID, tokenHash: rec.TokenHash, name: rec.Name, lastSeen: lastSeen, missing: true, orders: map[*item][]int{}}
		players[p.id] = p
		g.players = append(g.players, p)
	}
	for _, a := range s.Answers {
		if err := g.restoreAnswer(players[a.PlayerID], a); err != nil {
			return nil, err
		}
	}
	return g, g.pause()
}

func (g *Game) played() bool {
	return slices.ContainsFunc(g.items, func(it *item) bool { return len(it.rounds) > 0 })
}

func isOrder(order []int, n int) bool {
	sorted := slices.Sorted(slices.Values(order))
	for i, v := range sorted {
		if i != v {
			return false
		}
	}
	return len(sorted) == n
}

func (g *Game) restoreAnswer(p *player, a AnswerRecord) error {
	if p == nil || a.Item < 0 || a.Item >= len(g.items) || a.Round < 0 || a.Round > 1 {
		return fmt.Errorf("an answer does not fit the game")
	}
	it := g.items[a.Item]
	level := 0
	if a.Level != nil {
		level = *a.Level
	}
	if a.Option < 0 || a.Option >= len(it.q.Options) || level < 0 || level >= len(it.rules.ConfidenceLevels) {
		return fmt.Errorf("an answer does not fit question %d", a.Item)
	}
	// Answers and progress are recorded side by side, so an answer can be ahead.
	// Then the question it belongs to was open, and the ones before it were done.
	for len(it.rounds) <= a.Round {
		kind := question
		if len(it.rounds) > 0 {
			kind = revote
		}
		it.rounds = append(it.rounds, &round{answers: map[*player]*answer{}, limit: it.timeLimit(kind)})
		if g.phase != finished && a.Item >= g.at {
			for _, done := range g.items[g.at:a.Item] {
				done.revealed = !done.warmup
			}
			g.at, g.phase = a.Item, kind
		}
	}
	it.rounds[a.Round].answers[p] = &answer{option: a.Option, level: level, locked: true, saved: true, took: a.Took}
	return nil
}

// pause stops a restored game that was being played, and checks that it can go on.
func (g *Game) pause() error {
	switch g.phase {
	case lobby, finished:
		return nil
	case question, closed, discussion, revote, result:
	default:
		return fmt.Errorf("unknown phase %q", g.phase)
	}
	if g.at < 0 || g.at >= len(g.items) || len(g.current().rounds) == 0 {
		return fmt.Errorf("question %d was never opened", g.at)
	}
	g.resumeTo, g.phase = g.phase, paused
	return nil
}

// resume continues where the game was. Every clock starts again: nobody could
// answer or discuss while the server was away.
func (g *Game) resume(now time.Time) {
	it := g.current()
	switch g.resumeTo {
	case question, revote:
		g.enter(g.resumeTo, now, nil)
		g.startClock(g.currentRound().limit, now)
	case discussion:
		g.enter(discussion, now, it.rules.DiscussionDuration)
	case result:
		g.enter(result, now, g.rules.AutoAdvance)
	default:
		g.enter(g.resumeTo, now, nil)
	}
}
