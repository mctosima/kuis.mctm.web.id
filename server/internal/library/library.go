// Package library keeps the quizzes that hosts make in the app.
package library

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"unicode"
	"unicode/utf8"

	"kuis/internal/game"
	"kuis/internal/settings"
)

// These protect the server. They are server configuration, not host settings.
const (
	MaxQuizzes = 200 // per host
	MaxTitle   = 100 // characters
)

// Limits protect the server too. The editor gets them with the questions. Texts are in characters.
type Limits struct {
	Questions   int `json:"questions"`
	Text        int `json:"text"`
	Option      int `json:"option"`
	Explanation int `json:"explanation"`
}

var MaxContent = Limits{Questions: 100, Text: 2000, Option: 300, Explanation: 2000}

// Entry is one line in a host's list.
type Entry struct {
	ID        int64  `json:"id"`
	Title     string `json:"title"`
	Questions int    `json:"questions"`
	// Unfinished is how many questions have an issue.
	Unfinished int `json:"unfinished"`
}

func NewEntry(q game.Quiz) Entry {
	e := Entry{ID: q.ID, Title: q.Title, Questions: len(q.Questions)}
	last := 0
	for _, issue := range Issues(q.Questions) { // in order of their questions
		if issue.Question != last {
			last = issue.Question
			e.Unfinished++
		}
	}
	return e
}

var (
	// ErrNotFound also covers another host's quiz, so nobody learns that it exists.
	ErrNotFound = errors.New("this host has no such quiz")
	ErrFull     = errors.New("this host has too many quizzes")
	ErrTitle    = errors.New("the title is empty or too long")
	ErrChanged  = errors.New("the questions were changed after they were read")
	ErrTooMany  = errors.New("the quiz has too many questions")
)

// Library stores quizzes. Every method works only on the quizzes of the given
// host, which is a user id, or 0 when login is off.
type Library interface {
	// Quizzes returns the newest first.
	Quizzes(ctx context.Context, host int64) ([]Entry, error)
	Quiz(ctx context.Context, host, id int64) (game.Quiz, error)
	AddQuiz(ctx context.Context, host int64, q game.Quiz) (id int64, err error)
	RenameQuiz(ctx context.Context, host, id int64, title string) error
	// SaveQuestions replaces all questions, or none. It returns ErrChanged unless
	// they still are what revision stands for; saving what is already there is
	// always fine, so a save can be repeated. The questions must have passed
	// CleanQuestions and CheckQuestions. It returns the new revision.
	SaveQuestions(ctx context.Context, host, id int64, revision string, questions []settings.Question) (string, error)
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

// Revision stands for the content of the questions, so two windows can tell
// whether they started from the same ones.
func Revision(questions []settings.Question) (string, error) {
	if len(questions) == 0 {
		questions = []settings.Question{} // not null
	}
	raw, err := json.Marshal(questions)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:16]), nil
}

// MaySave decides between the revisions that are stored, that the host started from, and that the host sends.
func MaySave(stored, from, sent string) error {
	if stored != from && stored != sent {
		return ErrChanged
	}
	return nil
}

// Issue is a problem in one question, 1 being the first.
type Issue struct {
	Question int `json:"question"`
	settings.Problem
}

// CleanQuestions makes questions from a browser fit for storage. It only drops the
// one character that Postgres cannot store: spaces and line breaks matter in code.
func CleanQuestions(questions []settings.Question) {
	clean := func(text *string) { *text = strings.ReplaceAll(*text, "\x00", "") }
	for i := range questions {
		q := &questions[i]
		if q.Options == nil {
			q.Options = []string{} // not null
		}
		clean(&q.Text)
		clean(&q.Explanation)
		for j := range q.Options {
			clean(&q.Options[j])
		}
	}
}

// Issues lists the problems of questions that are already stored. It is never nil.
func Issues(questions []settings.Question) []Issue {
	issues, _, err := CheckQuestions(questions)
	if err != nil {
		return []Issue{} // too many; saving says so
	}
	return issues
}

// CheckQuestions lists the problems of all questions. A question that misses
// something is a draft, which can be saved but not played. A value that is never
// right, or too long, makes ok false. However bad the questions are, the list stays short.
func CheckQuestions(questions []settings.Question) (issues []Issue, ok bool, err error) {
	if len(questions) > MaxContent.Questions {
		return nil, false, ErrTooMany
	}
	issues, ok = []Issue{}, true
	for i, q := range questions {
		problems := q.Problems()
		length := func(code, text string, limit, option int) {
			if utf8.RuneCountInString(text) > limit {
				problems = append(problems, settings.Problem{Code: code, Option: option})
			}
		}
		length("text_too_long", q.Text, MaxContent.Text, 0)
		for j, o := range q.Options[:min(len(q.Options), settings.Types[q.Type].Max)] {
			length("option_too_long", o, MaxContent.Option, j+1)
		}
		length("explanation_too_long", q.Explanation, MaxContent.Explanation, 0)
		for _, p := range problems {
			issues = append(issues, Issue{Question: i + 1, Problem: p})
			ok = ok && p.Unfinished
		}
	}
	return issues, ok, nil
}
