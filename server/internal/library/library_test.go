package library_test

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"kuis/internal/library"
	"kuis/internal/library/librarytest"
	"kuis/internal/settings"
)

func TestMemory(t *testing.T) {
	m := library.NewMemory()
	m.HasImage = func(key string) bool { return key == "stored.png" }
	librarytest.Run(t, m, 1, 2, "stored.png", "halfway.png")
}

func TestMissingImages(t *testing.T) {
	questions := []settings.Question{{Image: "a"}, {}, {Image: "b"}, {Image: "c"}, {Image: "b"}}
	err := library.Missing(questions, func(key string) bool { return key == "a" })
	var missing library.MissingImages
	if !errors.As(err, &missing) {
		t.Fatal(err)
	}
	list, _ := json.Marshal(missing.Issues(questions))
	if want := `[{"question":3,"code":"image_missing"},{"question":4,"code":"image_missing"},{"question":5,"code":"image_missing"}]`; string(list) != want {
		t.Errorf("%s, want %s", list, want)
	}
	if err := library.Missing(questions[:2], func(key string) bool { return key == "a" }); err != nil {
		t.Error(err)
	}
}

func TestCleanTitle(t *testing.T) {
	long := strings.Repeat("é", library.MaxTitle)
	for in, want := range map[string]string{
		"  Dasar \n Algoritma\u200b ": "Dasar Algoritma", long: long, long + "x": "", " \t": "", "\u200b": "", "a\x00b": "ab",
	} {
		if got, err := library.CleanTitle(in); got != want || (err == nil) != (want != "") {
			t.Errorf("%q: %q, %v", in, got, err)
		}
	}
}

func TestCleanPresetName(t *testing.T) {
	long := strings.Repeat("é", library.MaxPresetName)
	for in, want := range map[string]string{" Kelas \n 7A\u200b ": "Kelas 7A", long: long, long + "x": "", " ": ""} {
		if got, err := library.CleanPresetName(in); got != want || (want == "") != errors.Is(err, library.ErrPresetName) {
			t.Errorf("%q: %q, %v", in, got, err)
		}
	}
}

func TestCheckQuestions(t *testing.T) {
	limits := library.MaxContent
	x := func(n int) string { return strings.Repeat("é", n) }
	full := settings.Question{Type: "multiple_choice", Text: x(limits.Text), Options: []string{x(limits.Option), "b"}, Correct: 1, Explanation: x(limits.Explanation)}
	quiz := slices.Repeat([]settings.Question{full}, limits.Questions)
	if issues, ok, err := library.CheckQuestions(quiz); err != nil || !ok || len(issues) != 0 {
		t.Errorf("a full quiz: %v, %v, %v", issues, ok, err)
	}
	if _, _, err := library.CheckQuestions(append(quiz, full)); !errors.Is(err, library.ErrTooMany) {
		t.Errorf("one question too many: %v", err)
	}

	long := settings.Question{Type: "multiple_choice", Text: x(limits.Text + 1), Options: []string{"a", x(limits.Option + 1)}, Correct: 1, Explanation: x(limits.Explanation + 1)}
	for want, questions := range map[string][]settings.Question{
		`true []`: nil,
		`true [{"question":2,"code":"option_empty","option":2},{"question":2,"code":"correct_missing"}]`:                                                {full, {Type: "true_false", Text: "Dua", Options: []string{"a", ""}}},
		`false [{"question":1,"code":"text_too_long"},{"question":1,"code":"option_too_long","option":2},{"question":1,"code":"explanation_too_long"}]`: {long},
		`false [{"question":1,"code":"correct_missing"},{"question":1,"code":"setting_invalid","setting":"time_limit"}]`: {{Type: "true_false", Text: "Satu", Options: []string{"a", "b"},
			Settings: settings.Values{"time_limit": json.RawMessage("4")}}},
	} {
		issues, ok, err := library.CheckQuestions(questions)
		list, _ := json.Marshal(issues)
		if got := map[bool]string{true: "true ", false: "false "}[ok] + string(list); got != want || err != nil {
			t.Errorf("got  %s, %v\nwant %s", got, err, want)
		}
	}
}

func TestCleanQuestions(t *testing.T) {
	questions := []settings.Question{{Text: " a\x00\n\tb ", Options: []string{"\x00c "}, Explanation: "\x00", Image: "a\x00"}, {}}
	library.CleanQuestions(questions)
	if q := questions[0]; q.Text != " a\n\tb " || q.Options[0] != "c " || q.Explanation != "" || q.Image != "a" || questions[1].Options == nil {
		t.Errorf("%+v", q)
	}
}
