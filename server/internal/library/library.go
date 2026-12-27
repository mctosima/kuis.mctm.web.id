// Package library keeps the quizzes that hosts make in the app.
package library

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"unicode"

	"kuis/internal/game"
	"kuis/internal/settings"
)

// These protect the server. They are server configuration, not host settings.
const (
	MaxQuizzes    = 200 // per host
	MaxTitle      = 100 // characters
	MaxPresets    = 20  // per host
	MaxPresetName = 40  // characters
)

// Limits protect the server too. The editor gets them with the questions. Texts are in characters.
type Limits struct {
	Questions   int `json:"questions"`
	Text        int `json:"text"`
	Option      int `json:"option"`
	Explanation int `json:"explanation"`
}

var MaxContent = Limits{Questions: 100, Text: settings.Longest.Text, Option: settings.Longest.Option, Explanation: settings.Longest.Explanation}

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
	ErrChanged  = errors.New("the quiz was changed after it was read")
	ErrTooMany  = errors.New("the quiz has too many questions")
)

// MissingImages are the keys of images that cannot be used, because they are not stored, or not completely.
type MissingImages []string

func (MissingImages) Error() string { return "a question has an image that is not stored" }

// Images lists the keys of the images of these questions.
func Images(questions []settings.Question) []string {
	var keys []string
	for _, q := range questions {
		if q.Image != "" {
			keys = append(keys, q.Image)
		}
	}
	return keys
}

// Missing returns MissingImages unless every image of the questions can be used. It does not matter which host sent
// an image: its key cannot be guessed, so whoever has it can see the image already.
func Missing(questions []settings.Question, usable func(key string) bool) error {
	missing := slices.DeleteFunc(Images(questions), usable)
	if len(missing) > 0 {
		return MissingImages(missing)
	}
	return nil
}

// Issues names the questions with these images.
func (m MissingImages) Issues(questions []settings.Question) []Issue {
	issues := []Issue{}
	for i, q := range questions {
		if q.Image != "" && slices.Contains(m, q.Image) {
			issues = append(issues, Issue{Question: i + 1, Problem: settings.Problem{Code: "image_missing"}})
		}
	}
	return issues
}

// Library stores quizzes and presets. Every method works only on those of the given
// host, which is a user id, or 0 when login is off.
type Library interface {
	PresetLibrary
	// Quizzes returns the newest first.
	Quizzes(ctx context.Context, host int64) ([]Entry, error)
	Quiz(ctx context.Context, host, id int64) (game.Quiz, error)
	AddQuiz(ctx context.Context, host int64, q game.Quiz) (id int64, err error)
	RenameQuiz(ctx context.Context, host, id int64, title string) error
	// SaveQuestions replaces all questions, or none. It returns ErrChanged unless
	// they still are what revision stands for; saving what is already there is
	// always fine, so a save can be repeated. The questions must have passed
	// CleanQuestions and CheckQuestions. It returns the new revision, or
	// MissingImages when a question has an image that cannot be used.
	SaveQuestions(ctx context.Context, host, id int64, revision string, questions []settings.Question) (string, error)
	// SaveSettings stores what ChangeSettings returns for the settings that are stored now, or nothing.
	SaveSettings(ctx context.Context, host, id int64, revision string, sent settings.Values) (SavedSettings, error)
	DeleteQuiz(ctx context.Context, host, id int64) error
}

// SavedSettings is what a quiz has after a save.
type SavedSettings struct {
	Values   settings.Values
	Revision string
	// Problems are the values that were sent but not stored. The rest is stored all the same.
	Problems []settings.Problem
}

// ChangeSettings decides what to store. Like SaveQuestions, it returns ErrChanged unless the stored settings
// still are what revision stands for, and a save can be repeated.
//
// With a value that is refused, only a repeat that would change nothing since revision is fine. The stored value stays in
// its place, so the result can look like a repeat when another window has saved a different value there. Accepting that
// would give this window the newer revision, and its next save would overwrite the other one unseen. A repeat after a lost
// answer cannot be told apart from that, so it is a conflict too: the page keeps everything that was typed and asks.
func ChangeSettings(stored settings.Values, revision string, sent settings.Values) (SavedSettings, error) {
	next, problems := settings.Merge(stored, sent)
	now, err := settings.Revision(stored)
	if err != nil {
		return SavedSettings{}, err
	}
	after, err := settings.Revision(next)
	if err != nil {
		return SavedSettings{}, err
	}
	if len(problems) > 0 && now != revision {
		return SavedSettings{}, ErrChanged
	}
	return SavedSettings{next, after, problems}, MaySave(now, revision, after)
}

// CleanTitle removes what cannot be seen and checks the length.
func CleanTitle(title string) (string, error) { return cleanLine(title, MaxTitle, ErrTitle) }

func cleanLine(text string, most int, wrong error) (string, error) {
	text = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) || unicode.IsSpace(r) {
			return r
		}
		return -1
	}, text)), " ")
	if text == "" || len([]rune(text)) > most {
		return "", wrong
	}
	return text, nil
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

// CleanQuestions makes questions from a browser fit for storage.
func CleanQuestions(questions []settings.Question) {
	for i := range questions {
		questions[i].Clean()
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
		problems := append(q.Problems(), q.TooLong()...)
		for _, p := range problems {
			issues = append(issues, Issue{Question: i + 1, Problem: p})
			ok = ok && p.Unfinished
		}
	}
	return issues, ok, nil
}
