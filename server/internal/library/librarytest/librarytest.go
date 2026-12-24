// Package librarytest checks that every Library behaves the same.
package librarytest

import (
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

// Run needs two hosts without quizzes. It leaves none behind.
func Run(t *testing.T, lib library.Library, host, other int64) {
	ctx := t.Context()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	titles := func(host int64) (list []string) {
		t.Helper()
		entries, err := lib.Quizzes(ctx, host)
		must(err)
		if entries == nil {
			t.Error("an empty list must not become null in JSON")
		}
		for _, e := range entries {
			list = append(list, e.Title)
		}
		return list
	}
	full := game.Quiz{Title: "Dua soal", Source: "ignored.json", Settings: settings.Values{"time_limit": json.RawMessage("null")}, Questions: []settings.Question{
		{Type: "multiple_choice", Text: "Satu\n\"é\"", Options: []string{"a", "b", "c"}, Correct: 3, Explanation: "Karena.", Settings: settings.Values{"time_limit": json.RawMessage("40")}},
		{Type: "true_false", Text: "Dua", Options: []string{"Benar", "Salah"}, Correct: 1},
	}}

	if got := titles(host); got != nil {
		t.Fatalf("starts with %q", got)
	}
	empty, err := lib.AddQuiz(ctx, host, game.Quiz{Title: "Kosong"})
	must(err)
	id, err := lib.AddQuiz(ctx, host, full)
	must(err)
	entries, err := lib.Quizzes(ctx, host)
	must(err)
	if want := []library.Entry{{ID: id, Title: "Dua soal", Questions: 2}, {ID: empty, Title: "Kosong"}}; !reflect.DeepEqual(entries, want) {
		t.Errorf("list %+v, want %+v", entries, want)
	}

	got, err := lib.Quiz(ctx, host, id)
	must(err)
	if got.ID != id || got.Source != "" || got.Title != full.Title || string(got.Settings["time_limit"]) != "null" || len(got.Questions) != 2 {
		t.Fatalf("read back %+v", got)
	}
	for i, q := range got.Questions {
		want := full.Questions[i]
		if string(q.Settings["time_limit"]) != string(want.Settings["time_limit"]) {
			t.Errorf("question %d: settings %s", i+1, q.Settings)
		}
		q.Settings, want.Settings = nil, nil
		if !reflect.DeepEqual(q, want) {
			t.Errorf("question %d: %+v, want %+v", i+1, q, want)
		}
	}
	if q, err := lib.Quiz(ctx, host, empty); err != nil || len(q.Questions) != 0 {
		t.Errorf("empty quiz: %+v, %v", q, err)
	}

	// Another host cannot see, change, or delete it.
	_, readErr := lib.Quiz(ctx, other, id)
	for what, err := range map[string]error{
		"read": readErr, "rename": lib.RenameQuiz(ctx, other, id, "Dicuri"), "delete": lib.DeleteQuiz(ctx, other, id),
		"rename unknown": lib.RenameQuiz(ctx, host, 1<<60, "x"), "delete unknown": lib.DeleteQuiz(ctx, host, 1<<60),
	} {
		if !errors.Is(err, library.ErrNotFound) {
			t.Errorf("%s: %v, want ErrNotFound", what, err)
		}
	}
	if got := titles(other); got != nil {
		t.Errorf("another host sees %q", got)
	}

	must(lib.RenameQuiz(ctx, host, empty, "Baru"))
	if got := titles(host); !reflect.DeepEqual(got, []string{"Dua soal", "Baru"}) {
		t.Errorf("after renaming: %q", got)
	}
	must(lib.DeleteQuiz(ctx, host, id))
	if _, err := lib.Quiz(ctx, host, id); !errors.Is(err, library.ErrNotFound) {
		t.Errorf("read a deleted quiz: %v", err)
	}

	for range library.MaxQuizzes - 1 {
		_, err := lib.AddQuiz(ctx, host, game.Quiz{Title: "x"})
		must(err)
	}
	if _, err := lib.AddQuiz(ctx, host, full); !errors.Is(err, library.ErrFull) {
		t.Errorf("one too many: %v, want ErrFull", err)
	}
	entries, err = lib.Quizzes(ctx, host)
	must(err)
	if len(entries) != library.MaxQuizzes {
		t.Errorf("%d quizzes, want %d", len(entries), library.MaxQuizzes)
	}
	otherID, err := lib.AddQuiz(ctx, other, full) // the limit is per host
	must(err)
	must(lib.DeleteQuiz(ctx, other, otherID))
	for _, e := range entries {
		must(lib.DeleteQuiz(ctx, host, e.ID))
	}
}
