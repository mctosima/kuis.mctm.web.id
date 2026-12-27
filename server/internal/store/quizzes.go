package store

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

var _ library.Library = (*Store)(nil)

// owned limits a query to quizzes that the host $1 made in the app.
const owned = `source is null and host_id is not distinct from nullif($1::bigint, 0)`

// questionList is all questions of a row of kuis.quizzes, in order, as JSON.
const questionList = `coalesce((
	select jsonb_agg(jsonb_build_object('type', type, 'text', text, 'options', options, 'correct', correct,
		'explanation', explanation, 'settings', settings, 'image', image) order by position)
	from kuis.questions where quiz_id = quizzes.id), '[]')`

// addQuestions stores the questions $2, made by jsonList, for the row of "quiz".
const addQuestions = `
	insert into kuis.questions (quiz_id, position, type, text, options, correct, explanation, settings, image)
	select quiz.id, q.position, q.type, q.text, q.options, q.correct, q.explanation, coalesce(q.settings, '{}'), q.image
	from quiz, rows from (jsonb_to_recordset($2::jsonb) as (type text, text text, options jsonb,
		correct smallint, explanation text, settings jsonb, image text)) with ordinality
		as q (type, text, options, correct, explanation, settings, image, position)`

func jsonList(questions []settings.Question) ([]byte, error) {
	if len(questions) == 0 {
		return []byte("[]"), nil // not null
	}
	return json.Marshal(questions)
}

// Quizzes checks one quiz at a time while they come in, so only one is in memory.
func (s *Store) Quizzes(ctx context.Context, host int64) ([]library.Entry, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	rows, err := s.desk.Query(ctx, `
		select id, title, `+questionList+`
		from kuis.quizzes where `+owned+` order by id desc`, host)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (library.Entry, error) {
		var q game.Quiz
		var questions []byte
		if err := row.Scan(&q.ID, &q.Title, &questions); err != nil {
			return library.Entry{}, err
		}
		err := json.Unmarshal(questions, &q.Questions)
		return library.NewEntry(q), err
	})
}

// Quiz reads everything in one query, so an edit cannot come in between.
func (s *Store) Quiz(ctx context.Context, host, id int64) (game.Quiz, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	q := game.Quiz{ID: id}
	var values, questions []byte
	err := s.desk.QueryRow(ctx, `
		select title, settings, `+questionList+`
		from kuis.quizzes where id = $2 and `+owned, host, id).Scan(&q.Title, &values, &questions)
	if errors.Is(err, pgx.ErrNoRows) {
		return game.Quiz{}, library.ErrNotFound
	}
	if err != nil {
		return game.Quiz{}, err
	}
	return q, errors.Join(json.Unmarshal(values, &q.Settings), json.Unmarshal(questions, &q.Questions))
}

// AddQuiz stores the quiz and its questions in one statement, so there is never half a quiz.
func (s *Store) AddQuiz(ctx context.Context, host int64, q game.Quiz) (id int64, err error) {
	own, err := object(q.Settings)
	if err != nil {
		return 0, err
	}
	questions, err := jsonList(q.Questions)
	if err != nil {
		return 0, err
	}
	ctx, cancel := patient(ctx)
	defer cancel()
	err = s.desk.QueryRow(ctx, `
		with quiz as (
			insert into kuis.quizzes (host_id, title, settings)
			select nullif($1::bigint, 0), $3, $4
			where (select count(*) from kuis.quizzes where `+owned+`) < $5
			returning id
		), content as (`+addQuestions+`)
		select id from quiz`, host, questions, q.Title, own, library.MaxQuizzes).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, library.ErrFull
	}
	return id, err
}

func (s *Store) RenameQuiz(ctx context.Context, host, id int64, title string) error {
	return s.changeQuiz(ctx, `update kuis.quizzes set title = $3, updated_at = now() where id = $2 and `+owned, host, id, title)
}

// SaveQuestions locks the quiz first, so of two windows that save at the same time
// the second one sees what the first one stored.
func (s *Store) SaveQuestions(ctx context.Context, host, id int64, revision string, questions []settings.Question) (string, error) {
	list, err := jsonList(questions)
	if err != nil {
		return "", err
	}
	sent, err := library.Revision(questions)
	if err != nil {
		return "", err
	}
	ctx, cancel := patient(ctx)
	defer cancel()
	var now string
	read := func(row pgx.Row) error {
		var raw []byte
		if err := row.Scan(&raw); err != nil {
			return err
		}
		var stored []settings.Question
		if err := json.Unmarshal(raw, &stored); err != nil {
			return err
		}
		now, err = library.Revision(stored)
		return err
	}
	err = pgx.BeginFunc(ctx, s.desk, func(tx pgx.Tx) error {
		// The questions need a statement of their own: one that waited for the lock still sees the old ones.
		batch := &pgx.Batch{}
		batch.Queue(`select id from kuis.quizzes where id = $2 and `+owned+` for update`, host, id).
			QueryRow(func(row pgx.Row) error { return row.Scan(new(int64)) })
		batch.Queue(`select `+questionList+` from kuis.quizzes where id = $1`, id).QueryRow(read)
		// When one is deleted between this and the insert, the database refuses the insert, and the browser tries again.
		usable := map[string]bool{}
		if keys := library.Images(questions); len(keys) > 0 {
			batch.Queue(`select key from kuis.images where key = any($1) and stored_at is not null`, keys).Query(func(rows pgx.Rows) error {
				var key string
				_, err := pgx.ForEachRow(rows, []any{&key}, func() error {
					usable[key] = true
					return nil
				})
				return err
			})
		}
		if err := tx.SendBatch(ctx, batch).Close(); err != nil {
			return err
		}
		if err := library.MaySave(now, revision, sent); err != nil {
			return err
		}
		if err := library.Missing(questions, func(key string) bool { return usable[key] }); err != nil {
			return err
		}
		batch = &pgx.Batch{}
		batch.Queue(`delete from kuis.questions where quiz_id = $1`, id)
		batch.Queue(`with quiz as (update kuis.quizzes set updated_at = now() where id = $1 returning id)`+addQuestions, id, list)
		batch.Queue(`select `+questionList+` from kuis.quizzes where id = $1`, id).QueryRow(read)
		return tx.SendBatch(ctx, batch).Close()
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", library.ErrNotFound
	}
	if err != nil {
		return "", err
	}
	return now, nil
}

// SaveSettings locks the quiz first, like SaveQuestions. The lock and the settings are in the same row, so whoever
// waited for the lock reads the new ones.
func (s *Store) SaveSettings(ctx context.Context, host, id int64, revision string, sent settings.Values) (saved library.SavedSettings, err error) {
	ctx, cancel := patient(ctx)
	defer cancel()
	err = pgx.BeginFunc(ctx, s.desk, func(tx pgx.Tx) error {
		var raw []byte
		if err := tx.QueryRow(ctx, `select settings from kuis.quizzes where id = $2 and `+owned+` for update`, host, id).Scan(&raw); err != nil {
			return err
		}
		var stored settings.Values
		if err := json.Unmarshal(raw, &stored); err != nil {
			return err
		}
		if saved, err = library.ChangeSettings(stored, revision, sent); err != nil {
			return err
		}
		next, err := object(saved.Values)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `update kuis.quizzes set settings = $2, updated_at = now() where id = $1`, id, next)
		return err
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return library.SavedSettings{}, library.ErrNotFound
	}
	if err != nil {
		return library.SavedSettings{}, err
	}
	return saved, nil
}

// DeleteQuiz leaves the games that were played with it; they have their own copy.
func (s *Store) DeleteQuiz(ctx context.Context, host, id int64) error {
	return s.changeQuiz(ctx, `delete from kuis.quizzes where id = $2 and `+owned, host, id)
}

func (s *Store) changeQuiz(ctx context.Context, sql string, args ...any) error {
	ctx, cancel := patient(ctx)
	defer cancel()
	tag, err := s.desk.Exec(ctx, sql, args...)
	if err == nil && tag.RowsAffected() == 0 {
		return library.ErrNotFound
	}
	return err
}
