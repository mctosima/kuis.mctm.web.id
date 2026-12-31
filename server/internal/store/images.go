package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"kuis/internal/images"
)

// cleanUpTimeout is longer than deskTimeout, because UnusedImages reads all games.
const cleanUpTimeout = 30 * time.Second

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

// OwnImages is asked just before the questions are saved. The first statement starts the wait of UnusedImages again, or waits for it
// and finds nothing. The second one starts after that, so it never returns an image that is being deleted.
func (s *Store) OwnImages(ctx context.Context, host int64, keys []string) (own []string, err error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	batch := &pgx.Batch{}
	batch.Queue(`
		update kuis.images set unused_since = null
		where key = any($2) and host_id is not distinct from nullif($1::bigint, 0) and unused_since is not null`, host, keys)
	batch.Queue(`
		select key from kuis.images
		where key = any($2) and host_id is not distinct from nullif($1::bigint, 0) and stored_at is not null`, host, keys,
	).Query(func(rows pgx.Rows) (err error) {
		own, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err
	})
	err = s.desk.SendBatch(ctx, batch).Close()
	return own, err
}

// UnusedImages first writes down since when each image is unused. The wait after that is for teachers who bring back a question
// or an image that they removed, and for uploads that are not in a saved question yet. An image whose time is up loses
// stored_at, and is from then on like an upload that stopped halfway.
func (s *Store) UnusedImages(ctx context.Context) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, cleanUpTimeout)
	defer cancel()
	defer context.AfterFunc(s.ctx, cancel)() // Close does not wait for it
	var keys []string
	batch := &pgx.Batch{}
	batch.Queue(`
		with used as materialized (
			select image as key from kuis.questions where image is not null
			union
			select jsonb_path_query(items, '$[*].question.image') #>> '{}' from kuis.games
		)
		update kuis.images i set unused_since = case when i.unused_since is null then now() end
		where (i.unused_since is null) <> exists (select from used where used.key = i.key)`)
	batch.Queue(`update kuis.images set stored_at = null where stored_at is not null and unused_since < now() - interval '7 days'`)
	batch.Queue(`select key from kuis.images where stored_at is null and created_at < now() - interval '1 day' order by created_at`).Query(func(rows pgx.Rows) (err error) {
		keys, err = pgx.CollectRows(rows, pgx.RowTo[string])
		return err
	})
	err := s.desk.SendBatch(ctx, batch).Close()
	return keys, err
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
