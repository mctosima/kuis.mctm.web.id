package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

// sampleID stands for the quiz file of the server. Everyone who may host can open and copy it.
const sampleID = 0

const (
	maxQuizBody = 16 << 10
	// Room for a quiz that uses all of library.MaxContent in any language.
	maxQuestionsBody = 5 << 19
	// A full quiz has about 2,000 values. Small ones, such as empty options, take
	// many times their size once they are decoded, so the bytes alone are no limit.
	maxQuestionsValues = 10_000
	// Room for every setting, with a warm-up question that uses all of settings.Longest.
	maxSettingsBody   = 64 << 10
	maxSettingsValues = 500
)

// sample reads the file each time, so edits apply to the next game.
func (s *server) sample() (game.Quiz, error) {
	raw, err := os.ReadFile(s.quizFile)
	if err != nil {
		return game.Quiz{}, err
	}
	q, err := game.ParseQuiz(raw)
	q.Source = filepath.Base(s.quizFile)
	return q, err
}

// quiz returns one of the host's own quizzes, or the sample.
func (s *server) quiz(ctx context.Context, host, id int64) (game.Quiz, error) {
	if id != sampleID {
		return s.quizzes.Quiz(ctx, host, id)
	}
	q, err := s.sample()
	if err != nil {
		return q, broken{err}
	}
	return q, nil
}

// broken is a mistake in the quiz itself, which the host can read and fix.
type broken struct{ error }

// refuse answers a request about a quiz, a preset, or a report that did not work.
func refuse(w http.ResponseWriter, what string, err error) {
	var wrong broken
	var refused library.Refused
	switch {
	case errors.Is(err, library.ErrNotFound):
		reply(w, http.StatusNotFound, map[string]string{"error": "quiz_not_found"})
	case errors.Is(err, library.ErrFull):
		reply(w, http.StatusConflict, map[string]string{"error": "quiz_limit"})
	case errors.Is(err, library.ErrTitle):
		reply(w, http.StatusBadRequest, map[string]string{"error": "title_invalid"})
	case errors.Is(err, library.ErrChanged):
		reply(w, http.StatusConflict, map[string]string{"error": "quiz_changed"})
	case errors.Is(err, library.ErrTooMany):
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "question_limit"})
	case errors.Is(err, library.ErrNoPreset):
		reply(w, http.StatusNotFound, map[string]string{"error": "preset_not_found"})
	case errors.Is(err, library.ErrNoReport):
		reply(w, http.StatusNotFound, map[string]string{"error": "report_not_found"})
	case errors.Is(err, library.ErrReportSaving):
		reply(w, http.StatusConflict, map[string]string{"error": "report_saving"})
	case errors.Is(err, library.ErrPresetsFull):
		reply(w, http.StatusConflict, map[string]string{"error": "preset_limit"})
	case errors.Is(err, library.ErrPresetName):
		reply(w, http.StatusBadRequest, map[string]string{"error": "preset_name_invalid"})
	case errors.Is(err, library.ErrPresetTaken):
		reply(w, http.StatusConflict, map[string]string{"error": "preset_name_taken"})
	case errors.As(err, &refused):
		reply(w, http.StatusUnprocessableEntity, map[string]any{"error": "preset_invalid", "problems": refused.Problems})
	case errors.As(err, &wrong):
		reply(w, http.StatusUnprocessableEntity, map[string]string{"error": "quiz_invalid", "detail": wrong.Error()})
	default:
		unavailable(w, what, err)
	}
}

// quizID reads the id from the address.
func quizID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		return 0, library.ErrNotFound
	}
	return id, nil
}

var errTooManyValues = errors.New("the request has too many values")

// valueLimit reads JSON and stops when it has more than left values, before they are decoded.
type valueLimit struct {
	io.Reader
	left            int
	quoted, escaped bool
}

func (l *valueLimit) Read(p []byte) (int, error) {
	n, err := l.Reader.Read(p)
	for _, c := range p[:n] {
		switch {
		case l.escaped:
			l.escaped = false
		case l.quoted && c == '\\':
			l.escaped = true
		case c == '"':
			l.quoted = !l.quoted
		case !l.quoted && (c == ',' || c == '[' || c == '{'): // one before every value, or more
			l.left--
		}
	}
	if l.left < 0 {
		return 0, errTooManyValues
	}
	return n, err
}

// readBody accepts a missing body as an empty one.
func readBody(w http.ResponseWriter, r *http.Request, v any) bool {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxQuizBody)).Decode(v)
	if err == nil || errors.Is(err, io.EOF) {
		return true
	}
	reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
	return false
}

// readContent reads what a host wrote, within these limits.
func readContent(w http.ResponseWriter, r *http.Request, v any, bytes int64, values int) bool {
	body := json.NewDecoder(&valueLimit{Reader: http.MaxBytesReader(w, r.Body, bytes), left: values})
	body.DisallowUnknownFields() // better refused than lost
	err := body.Decode(v)
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) || errors.Is(err, errTooManyValues) {
		reply(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "quiz_too_large"})
		return false
	}
	if err != nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return false
	}
	return true
}

func (s *server) listQuizzes(w http.ResponseWriter, r *http.Request, host int64) {
	list, err := s.quizzes.Quizzes(r.Context(), host)
	if err != nil {
		refuse(w, "list quizzes", err)
		return
	}
	answer := map[string]any{"quizzes": list, "title_max": library.MaxTitle}
	if q, err := s.sample(); err != nil {
		answer["sample_error"] = err.Error() // a mistake in the file must not hide the host's own quizzes
	} else {
		answer["sample"] = library.NewEntry(q)
	}
	reply(w, http.StatusOK, answer)
}

// addQuiz makes an empty quiz, or a copy of the one in "from". "settings_from" copies only the settings of a quiz.
// "settings" replace those of "from", and stand in for those of "settings_from" when that quiz is gone. With none of
// the three, the quiz starts with the preset that the host marked for new quizzes.
func (s *server) addQuiz(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Title        string          `json:"title"`
		From         *int64          `json:"from"`
		SettingsFrom *int64          `json:"settings_from"`
		Settings     settings.Values `json:"settings"`
	}
	if !readContent(w, r, &ask, maxSettingsBody, maxSettingsValues) {
		return
	}
	title, err := library.CleanTitle(ask.Title)
	var q game.Quiz
	if err == nil && ask.From != nil {
		q, err = s.quiz(r.Context(), host, *ask.From)
	}
	copied := false
	if err == nil && ask.SettingsFrom != nil {
		var source game.Quiz
		source, err = s.quiz(r.Context(), host, *ask.SettingsFrom)
		if copied = err == nil; copied {
			q.Settings = source.Settings
		} else if errors.Is(err, library.ErrNotFound) {
			err = nil
		}
	}
	if err == nil && ask.From == nil && ask.SettingsFrom == nil && ask.Settings == nil {
		q.Settings, err = s.quizzes.ForNewQuizzes(r.Context(), host)
		q.Settings = settings.Usable(q.Settings)
	}
	if err == nil {
		if ask.Settings != nil && !copied {
			q.Settings, _ = settings.Merge(q.Settings, ask.Settings)
		}
		q.Title = title
		q.ID, err = s.quizzes.AddQuiz(r.Context(), host, q)
	}
	if err != nil {
		refuse(w, "add a quiz", err)
		return
	}
	reply(w, http.StatusCreated, library.NewEntry(q))
}

func (s *server) renameQuiz(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Title string `json:"title"`
	}
	if !readBody(w, r, &ask) {
		return
	}
	id, err := quizID(r)
	var title string
	if err == nil {
		title, err = library.CleanTitle(ask.Title)
	}
	if err == nil {
		err = s.quizzes.RenameQuiz(r.Context(), host, id, title)
	}
	if err != nil {
		refuse(w, "rename a quiz", err)
		return
	}
	reply(w, http.StatusOK, map[string]string{"title": title})
}

// questions sends the correct answers, so it is only for the host who owns the quiz.
func (s *server) questions(w http.ResponseWriter, r *http.Request, host int64) {
	id, err := quizID(r)
	var q game.Quiz
	if err == nil {
		q, err = s.quizzes.Quiz(r.Context(), host, id)
	}
	var revision string
	if err == nil {
		revision, err = library.Revision(q.Questions)
	}
	if err != nil {
		refuse(w, "read questions", err)
		return
	}
	if q.Questions == nil {
		q.Questions = []settings.Question{} // not null
	}
	answer := map[string]any{
		"title": q.Title, "revision": revision, "questions": q.Questions, "issues": library.Issues(q.Questions),
		"settings": settings.Known(q.Settings), // only to take along in a copy
		"limits":   library.MaxContent, "types": settings.Types,
		"host": host, // the page names it when it adds an image
	}
	if on := s.editorImages(); on != nil {
		answer["images"] = on
	}
	// A value that cannot be used must not keep the host from the questions, nor hide the other rules.
	if rules, err := settings.Resolve(settings.Usable(q.Settings)); err == nil {
		answer["phone"] = phoneRules{rules.TimeLimit, rules.Multiplier, rules.QuestionOnPhone}
	}
	reply(w, http.StatusOK, answer)
}

// phoneRules are the rules of a quiz that change how a question looks on a phone. A question can have its own time limit and multiplier.
type phoneRules struct {
	TimeLimit       *int `json:"time_limit"` // null is no limit
	Multiplier      int  `json:"multiplier"`
	QuestionOnPhone bool `json:"question_on_phone"`
}

// saveQuestions replaces all questions of a quiz. Unfinished ones are saved too, and
// listed in the answer.
func (s *server) saveQuestions(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Revision  string               `json:"revision"`
		Questions *[]settings.Question `json:"questions"` // a missing list must not empty the quiz
	}
	if !readContent(w, r, &ask, maxQuestionsBody, maxQuestionsValues) {
		return
	}
	if ask.Questions == nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return
	}
	id, err := quizID(r)
	var issues []library.Issue
	ok := true
	if err == nil {
		library.CleanQuestions(*ask.Questions)
		issues, ok, err = library.CheckQuestions(*ask.Questions)
	}
	if err == nil && ok {
		var unknown []library.Issue
		unknown, err = s.unknownImages(r.Context(), host, *ask.Questions)
		issues, ok = append(issues, unknown...), len(unknown) == 0
		if err == nil && !ok { // the images are not what is wrong when the quiz is of another host, or gone
			_, err = s.quizzes.Quiz(r.Context(), host, id)
		}
	}
	if err == nil && !ok {
		reply(w, http.StatusUnprocessableEntity, map[string]any{"error": "questions_invalid", "issues": issues})
		return
	}
	var revision string
	if err == nil {
		revision, err = s.quizzes.SaveQuestions(r.Context(), host, id, ask.Revision, *ask.Questions)
	}
	if err != nil {
		refuse(w, "save questions", err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"revision": revision, "issues": issues})
}

// settings sends the answer of the warm-up question, so like the questions it is only for the host who owns the quiz.
func (s *server) settings(w http.ResponseWriter, r *http.Request, host int64) {
	id, err := quizID(r)
	var q game.Quiz
	if err == nil {
		q, err = s.quizzes.Quiz(r.Context(), host, id)
	}
	var revision string
	if err == nil {
		revision, err = settings.Revision(q.Settings)
	}
	var state map[string]any
	if err == nil {
		state, err = settingsState(q.Settings, revision, settings.Check(q.Settings))
	}
	if err != nil {
		refuse(w, "read settings", err)
		return
	}
	state["title"], state["values"] = q.Title, settings.Tidy(q.Settings)
	state["host"] = host // the page names it in its requests about presets
	state["groups"], state["settings"] = settings.Groups, settings.Definitions
	state["limits"], state["types"] = library.MaxContent, settings.Types // of the warm-up question
	reply(w, http.StatusOK, state)
}

// saveSettings stores every value that can be used, and names the others in "problems".
func (s *server) saveSettings(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Revision string           `json:"revision"`
		Values   *settings.Values `json:"values"` // missing values must not reset the quiz
	}
	if !readContent(w, r, &ask, maxSettingsBody, maxSettingsValues) {
		return
	}
	if ask.Values == nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return
	}
	id, err := quizID(r)
	var saved library.SavedSettings
	if err == nil {
		saved, err = s.quizzes.SaveSettings(r.Context(), host, id, ask.Revision, *ask.Values)
	}
	var state map[string]any
	if err == nil {
		state, err = settingsState(saved.Values, saved.Revision, saved.Problems)
	}
	if err != nil {
		refuse(w, "save settings", err)
		return
	}
	reply(w, http.StatusOK, state)
}

// settingsState is what the page needs after reading and after every save.
func settingsState(stored settings.Values, revision string, problems []settings.Problem) (map[string]any, error) {
	advice, ranges, err := settings.Advise(stored)
	return map[string]any{"revision": revision, "problems": problems, "advice": advice, "ranges": ranges}, err
}

func (s *server) deleteQuiz(w http.ResponseWriter, r *http.Request, host int64) {
	id, err := quizID(r)
	if err == nil {
		err = s.quizzes.DeleteQuiz(r.Context(), host, id)
	}
	if err != nil {
		refuse(w, "delete a quiz", err)
		return
	}
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}

// quizInfo never sends the questions, because the start page may be on the projector.
func (s *server) quizInfo(w http.ResponseWriter, r *http.Request, host int64) {
	id, err := quizID(r)
	var q game.Quiz
	if err == nil {
		q, err = s.quiz(r.Context(), host, id)
	}
	if err != nil {
		refuse(w, "read a quiz", err)
		return
	}
	rules, err := settings.Resolve(settings.Known(q.Settings))
	if err != nil {
		refuse(w, "read a quiz", broken{err})
		return
	}
	levels := []game.LevelView{}
	if rules.ConfidenceEnabled {
		ranges := settings.BestRanges(rules.ConfidenceLevels)
		for i, l := range rules.ConfidenceLevels {
			levels = append(levels, game.LevelView{Level: l, Range: ranges[i]})
		}
	}
	reply(w, http.StatusOK, map[string]any{
		"title": q.Title, "questions": len(q.Questions), "issues": library.Issues(q.Questions), "levels": levels,
		"warmup": rules.WarmupEnabled, "time_limit": rules.TimeLimit,
		"discussion": rules.DiscussionEnabled, "revote_scoring": rules.RevoteScoring,
		"speed_bonus": rules.SpeedBonusMax, "changed": settings.Changes(q.Settings),
	})
}

func (s *server) createGame(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct {
		Quiz int64 `json:"quiz"` // none means the sample
	}
	if !readBody(w, r, &ask) {
		return
	}
	q, err := s.quiz(r.Context(), host, ask.Quiz)
	if err == nil {
		q.Settings = settings.Known(q.Settings)
		// The same issues as on the start page, which offers no game when there are any.
		if issues := library.Issues(q.Questions); len(issues) > 0 || len(q.Questions) == 0 {
			reply(w, http.StatusUnprocessableEntity, map[string]any{"error": "quiz_unfinished", "issues": issues})
			return
		}
		if wrong := q.Check(); wrong != nil {
			err = broken{wrong}
		}
	}
	if err != nil {
		refuse(w, "read a quiz", err)
		return
	}
	code, token, err := s.hub.Create(r.Context(), q, host)
	if err != nil {
		log.Printf("open a game: %v", err)
		reply(w, http.StatusInternalServerError, map[string]string{"error": "failed"})
		return
	}
	reply(w, http.StatusCreated, map[string]string{"code": code, "token": token, "join_url": s.joinURL()})
}

// checkGame tells a window whether the game that its browser remembers can still go on, without attaching to it.
// other means that it can, but only for the account that opened it.
// It is a POST so that the token stays out of addresses and logs.
func (s *server) checkGame(w http.ResponseWriter, r *http.Request, host int64) {
	var ask struct{ Code, Token string }
	if !readBody(w, r, &ask) {
		return
	}
	running, other := s.hub.Running(ask.Code, ask.Token, host)
	answer := map[string]bool{"running": running}
	if other {
		answer["other"] = true
	}
	reply(w, http.StatusOK, answer)
}
