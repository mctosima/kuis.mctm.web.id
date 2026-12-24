// Package library keeps the quizzes that hosts make in the app.
package library

import (
	"context"
	"errors"
	"strings"
	"unicode"

	"kuis/internal/game"
)

// These protect the server. They are server configuration, not host settings.
const (
	MaxQuizzes = 200 // per host
	MaxTitle   = 100 // characters
)

// Entry is one line in a host's list.
type Entry struct {
	ID        int64  `json:"id"`
	Title     string `json:"title"`
	Questions int    `json:"questions"`
}

var (
	// ErrNotFound also covers another host's quiz, so nobody learns that it exists.
	ErrNotFound = errors.New("this host has no such quiz")
	ErrFull     = errors.New("this host has too many quizzes")
	ErrTitle    = errors.New("the title is empty or too long")
)

// Library stores quizzes. Every method works only on the quizzes of the given
// host, which is a user id, or 0 when login is off.
type Library interface {
	// Quizzes returns the newest first.
	Quizzes(ctx context.Context, host int64) ([]Entry, error)
	Quiz(ctx context.Context, host, id int64) (game.Quiz, error)
	AddQuiz(ctx context.Context, host int64, q game.Quiz) (id int64, err error)
	RenameQuiz(ctx context.Context, host, id int64, title string) error
	DeleteQuiz(ctx context.Context, host, id int64) error
}

// CleanTitle removes what cannot be seen and checks the length.
func CleanTitle(title string) (string, error) {
	title = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) || unicode.IsSpace(r) {
			return r
		}
		return -1
	}, title)), " ")
	if title == "" || len([]rune(title)) > MaxTitle {
		return "", ErrTitle
	}
	return title, nil
}
