package store

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"kuis/internal/game"
	"kuis/internal/library"
)

var _ library.Reports = (*Store)(nil)

// reportPatience is how long after the end of a game its report waits for answers that are still being written. That
// normally takes a second: the end is itself written through the same queue, so the database was reachable then. A write
// that hangs is stopped after 3 seconds and tried again after at most 4, so this allows about 8 tries. What still
// fails then may fail forever, and must not keep the rest of the class from the teacher.
const reportPatience = time.Minute

// finishedOf limits a query to the finished games of the host $1. Not "is not distinct from", which cannot use the index on host_id.
func finishedOf(host int64) string {
	if host == 0 {
		return `$1::bigint = 0 and host_id is null and finished_at is not null`
	}
	return `host_id = $1 and finished_at is not null`
}

func (s *Store) FinishedGames(ctx context.Context, host, before int64, limit int) ([]library.FinishedGame, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	// Without a round there was only a waiting room.
	rows, err := s.desk.Query(ctx, `
		select id, title, created_at, (select count(*) from kuis.players where game_id = games.id)
		from kuis.games where `+finishedOf(host)+` and ($2::bigint = 0 or id < $2) and jsonb_path_exists(progress, '$[*].rounds[*]')
		order by id desc limit $3`, host, before, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[library.FinishedGame])
}

func (s *Store) FinishedGame(ctx context.Context, host, id int64) (game.SavedGame, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	// First whether it is finished, then the queue, and only then the game. The end of a game is queued after all its
	// answers and scores, so once it can be read and the queue has nothing left, everything is there.
	var ended float64 // seconds ago, by the database's clock alone
	err := s.desk.QueryRow(ctx, `select extract(epoch from now() - finished_at)::float8 from kuis.games where `+finishedOf(host)+` and id = $2`, host, id).Scan(&ended)
	if errors.Is(err, pgx.ErrNoRows) {
		return game.SavedGame{}, library.ErrNoReport
	}
	if err != nil {
		return game.SavedGame{}, err
	}
	saving := s.saving(id)
	if saving && ended < reportPatience.Seconds() {
		return game.SavedGame{}, library.ErrReportSaving
	}
	var g game.SavedGame
	snapshot := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err = pgx.BeginTxFunc(ctx, s.desk, snapshot, func(tx pgx.Tx) error {
		list, err := loadGames(ctx, tx, finishedOf(host)+` and id = $2`, host, id)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			return library.ErrNoReport
		}
		g = list[0]
		g.Incomplete = saving
		// Apart from loadGames, so that a running game never has them.
		rows, err := tx.Query(ctx, `select id, coalesce(student_id, ''), score is null from kuis.players where game_id = $1`, id)
		if err != nil {
			return err
		}
		numbers := map[string]string{}
		var player, number string
		var noScore bool // the last write of a player never arrived, so neither may the ones before it
		if _, err := pgx.ForEachRow(rows, []any{&player, &number, &noScore}, func() error {
			numbers[player] = number
			g.Incomplete = g.Incomplete || noScore
			return nil
		}); err != nil {
			return err
		}
		for i := range g.Players {
			g.Players[i].StudentID = numbers[g.Players[i].ID]
		}
		return nil
	})
	return g, err
}
