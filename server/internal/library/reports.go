package library

import (
	"context"
	"time"

	"kuis/internal/game"
)

// ReportsPerPage protects the server. It is server configuration, not a host setting.
const ReportsPerPage = 50

// FinishedGame is one line in a host's list of reports.
type FinishedGame struct {
	ID       int64     `json:"id"`
	Title    string    `json:"title"`
	OpenedAt time.Time `json:"opened_at"`
	Players  int       `json:"players"`
}

// Reports reads the finished games of a host, which is a user id, or 0 when login is off. A game that still runs, or
// that belongs to somebody else, does not exist here. Only a database has them: the memory forgets a game and never
// keeps an ID number.
type Reports interface {
	// FinishedGames returns the newest first, at most limit, and only older ones than the game before unless that is 0.
	// A waiting room that was closed is left out.
	FinishedGames(ctx context.Context, host, before int64, limit int) ([]FinishedGame, error)
	// FinishedGame returns everything of one game, with the ID numbers, or ErrNoReport. Just after the end it can be
	// ErrReportSaving, but never for long: then the game comes marked as incomplete.
	FinishedGame(ctx context.Context, host, id int64) (game.SavedGame, error)
}
