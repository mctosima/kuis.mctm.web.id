package store

import (
	"context"

	"github.com/jackc/pgx/v5"

	"kuis/internal/game"
	"kuis/internal/library"
)

var _ library.Reports = (*Store)(nil)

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
	var g game.SavedGame
	snapshot := pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}
	err := pgx.BeginTxFunc(ctx, s.desk, snapshot, func(tx pgx.Tx) error {
		list, err := loadGames(ctx, tx, finishedOf(host)+` and id = $2`, host, id)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			return library.ErrNoReport
		}
		g = list[0]
		// Apart from loadGames, so that a running game never has them.
		rows, err := tx.Query(ctx, `select id, student_id from kuis.players where game_id = $1 and student_id is not null`, id)
		if err != nil {
			return err
		}
		numbers := map[string]string{}
		var player, number string
		if _, err := pgx.ForEachRow(rows, []any{&player, &number}, func() error {
			numbers[player] = number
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
