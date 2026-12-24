package store

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"

	"kuis/internal/game"
	"kuis/internal/library"
)

var _ library.Library = (*Store)(nil)

// owned limits a query to quizzes that the host $1 made in the app.
const owned = `source is null and host_id is not distinct from nullif($1::bigint, 0)`

func (s *Store) Quizzes(ctx context.Context, host int64) ([]library.Entry, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	rows, err := s.desk.Query(ctx, `
		select id, title, (select count(*) from kuis.questions where quiz_id = quizzes.id)
		from kuis.quizzes where `+owned+` order by id desc`, host)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[library.Entry])
}

// Quiz reads everything in one query, so an edit cannot come in between.
func (s *Store) Quiz(ctx context.Context, host, id int64) (game.Quiz, error) {
	ctx, cancel := context.WithTimeout(ctx, deskTimeout)
	defer cancel()
	q := game.Quiz{ID: id}
	var values, questions []byte
	err := s.desk.QueryRow(ctx, `
		select title, settings, coalesce((
			select jsonb_agg(jsonb_build_object('type', type, 'text', text, 'options', options, 'correct', correct,
				'explanation', explanation, 'settings', settings) order by position)
			from kuis.questions where quiz_id = quizzes.id), '[]')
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
	questions := []byte("[]")
	if len(q.Questions) > 0 {
		if questions, err = json.Marshal(q.Questions); err != nil {
			return 0, err
		}
	}
	ctx, cancel := patient(ctx)
	defer cancel()
	err = s.desk.QueryRow(ctx, `
		with quiz as (
			insert into kuis.quizzes (host_id, title, settings)
			select nullif($1::bigint, 0), $2, $3
			where (select count(*) from kuis.quizzes where `+owned+`) < $5
			returning id
		), content as (
			insert into kuis.questions (quiz_id, position, type, text, options, correct, explanation, settings)
			select quiz.id, q.position, q.type, q.text, q.options, q.correct, q.explanation, coalesce(q.settings, '{}')
			from quiz, rows from (jsonb_to_recordset($4::jsonb) as (type text, text text, options jsonb,
				correct smallint, explanation text, settings jsonb)) with ordinality
				as q (type, text, options, correct, explanation, settings, position)
		)
		select id from quiz`, host, q.Title, own, questions, library.MaxQuizzes).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, library.ErrFull
	}
	return id, err
}

func (s *Store) RenameQuiz(ctx context.Context, host, id int64, title string) error {
	return s.changeQuiz(ctx, `update kuis.quizzes set title = $3, updated_at = now() where id = $2 and `+owned, host, id, title)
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
