package store

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"kuis/internal/library"
	"kuis/internal/settings"
)

// ownPresets reads the presets of the host $1.
const ownPresets = `select id, name, settings, for_new from kuis.presets where ` + mine + ` order by id`

// mine limits a query to presets of the host $1.
const mine = `host_id is not distinct from nullif($1::bigint, 0)`

func readPreset(row pgx.CollectableRow) (p library.Preset, err error) {
	var values []byte
	if err := row.Scan(&p.ID, &p.Name, &values, &p.ForNew); err != nil {
		return p, err
	}
	return p, json.Unmarshal(values, &p.Values)
}

func (s *Store) Presets(ctx context.Context, host int64) ([]library.Preset, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	rows, err := s.desk.Query(ctx, ownPresets, host)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, readPreset)
}

func (s *Store) AddPreset(ctx context.Context, host int64, p library.Preset) (library.Preset, error) {
	return s.putPreset(ctx, host, func(own []library.Preset) (library.Preset, error) { return library.AddTo(own, p) })
}

func (s *Store) ChangePreset(ctx context.Context, host, id int64, change library.PresetChange) (library.Preset, error) {
	return s.putPreset(ctx, host, func(own []library.Preset) (library.Preset, error) { return library.ChangeIn(own, id, change) })
}

// putPreset stores what decide makes of the host's presets. One host's saves wait for each other, so the limit and the single mark
// also hold when two arrive together.
func (s *Store) putPreset(ctx context.Context, host int64, decide func(own []library.Preset) (library.Preset, error)) (p library.Preset, err error) {
	ctx, cancel := patient(ctx)
	defer cancel()
	err = pgx.BeginFunc(ctx, s.desk, func(tx pgx.Tx) error {
		// There is no row to lock without a preset or without login. The presets need a statement of their own, to see what the one before stored.
		var own []library.Preset
		batch := &pgx.Batch{}
		batch.Queue(`select pg_advisory_xact_lock(hashtextextended('kuis.presets ' || $1::bigint, 0))`, host)
		batch.Queue(ownPresets, host).Query(func(rows pgx.Rows) (err error) {
			own, err = pgx.CollectRows(rows, readPreset)
			return err
		})
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return err
		}
		if p, err = decide(own); err != nil {
			return err
		}
		values, err := object(p.Values)
		if err != nil {
			return err
		}
		batch = &pgx.Batch{}
		if p.ForNew {
			batch.Queue(`update kuis.presets set for_new = false where `+mine+` and for_new and id <> $2`, host, p.ID)
		}
		if p.ID == 0 {
			batch.Queue(`insert into kuis.presets (host_id, name, settings, for_new) values (nullif($1::bigint, 0), $2, $3, $4) returning id`, host, p.Name, values, p.ForNew).
				QueryRow(func(row pgx.Row) error { return row.Scan(&p.ID) })
		} else {
			batch.Queue(`update kuis.presets set name = $3, settings = $4, for_new = $5, updated_at = now() where id = $2 and `+mine+` returning id`, host, p.ID, p.Name, values, p.ForNew).
				QueryRow(func(row pgx.Row) error { return row.Scan(&p.ID) }) // no row when it was deleted meanwhile
		}
		return tx.SendBatch(ctx, batch).Close()
	})
	var wrong *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		err = library.ErrNoPreset
	case errors.As(err, &wrong) && wrong.ConstraintName == "presets_name": // the database can see two letters as the same where Go does not
		err = library.ErrPresetTaken
	}
	if err != nil {
		return library.Preset{}, err
	}
	return p, nil
}

func (s *Store) DeletePreset(ctx context.Context, host, id int64) error {
	ctx, cancel := patient(ctx)
	defer cancel()
	tag, err := s.desk.Exec(ctx, `delete from kuis.presets where id = $2 and `+mine, host, id)
	if err == nil && tag.RowsAffected() == 0 {
		return library.ErrNoPreset
	}
	return err
}

func (s *Store) ForNewQuizzes(ctx context.Context, host int64) (values settings.Values, err error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	var raw []byte
	err = s.desk.QueryRow(ctx, `select settings from kuis.presets where `+mine+` and for_new`, host).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return values, json.Unmarshal(raw, &values)
}
