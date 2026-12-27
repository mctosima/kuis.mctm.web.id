package store

import (
	"context"

	"github.com/jackc/pgx/v5"

	"kuis/internal/images"
)

var (
	_ images.Index  = (*Store)(nil)
	_ images.Owners = (*Store)(nil)
)

// ReserveImage lets one image in at a time, so that two at the same moment cannot both take the last place.
// The batch is one transaction. The second statement starts after the lock, so it sees what the others added.
func (s *Store) ReserveImage(ctx context.Context, host int64, img images.Image) error {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	var ofHost int
	var total int64
	var added bool
	batch := &pgx.Batch{}
	batch.Queue(`select pg_advisory_xact_lock(hashtext('kuis.images'))`)
	batch.Queue(`
		with used as (
			select count(*) filter (where host_id is not distinct from nullif($1::bigint, 0)) as of_host, coalesce(sum(bytes), 0)::bigint as total
			from kuis.images
		), added as (
			insert into kuis.images (host_id, key, type, bytes, width, height)
			select nullif($1::bigint, 0), $2, $3, $4::integer, $5, $6 from used where of_host < $7 and total + $4::integer <= $8
			returning key
		)
		select of_host, total, exists (select from added) from used`,
		host, img.Key, img.Type, img.Bytes, img.Width, img.Height, images.MaxPerHost, int64(images.MaxTotal),
	).QueryRow(func(row pgx.Row) error { return row.Scan(&ofHost, &total, &added) })
	if err := s.desk.SendBatch(ctx, batch).Close(); err != nil || added {
		return err
	}
	return images.MayAdd(ofHost, total, img)
}

func (s *Store) ImageStored(ctx context.Context, key string) error {
	return s.changeImage(ctx, `update kuis.images set stored_at = now() where key = $1`, key)
}

func (s *Store) ForgetImage(ctx context.Context, key string) error {
	return s.changeImage(ctx, `delete from kuis.images where key = $1`, key)
}

func (s *Store) OwnImages(ctx context.Context, host int64, keys []string) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	rows, err := s.desk.Query(ctx, `
		select key from kuis.images
		where key = any($2) and host_id is not distinct from nullif($1::bigint, 0) and stored_at is not null`, host, keys)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

func (s *Store) changeImage(ctx context.Context, sql, key string) error {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	tag, err := s.desk.Exec(ctx, sql, key)
	if err == nil && tag.RowsAffected() == 0 {
		return pgx.ErrNoRows
	}
	return err
}
