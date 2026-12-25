package settings

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

func TestEveryRuleHasADefault(t *testing.T) {
	typ := reflect.TypeFor[Rules]()
	for i := range typ.NumField() {
		if key := typ.Field(i).Tag.Get("json"); defaults[key] == nil {
			t.Errorf("%s has no entry in defaults.json", key)
		}
	}
	if typ.NumField() != len(definitions) {
		t.Errorf("%d rules but %d definitions", typ.NumField(), len(definitions))
	}
}

func TestLaterLayersWin(t *testing.T) {
	r, err := Resolve(
		Values{"time_limit": json.RawMessage("60"), "leaderboard.size": json.RawMessage("8")},
		Values{"time_limit": json.RawMessage("null")},
	)
	if err != nil {
		t.Fatal(err)
	}
	if r.TimeLimit != nil || r.LeaderboardSize != 8 || !r.ConfidenceEnabled {
		t.Errorf("got %+v", r)
	}
	again, _ := Resolve()
	if again.TimeLimit == nil || *again.TimeLimit != 30 {
		t.Error("a layer changed the defaults")
	}
}

func TestRejectsBadValues(t *testing.T) {
	for key, raw := range map[string]string{
		"time_limit": "4", "leaderboard.size": "21", "tie_break": `"coin"`, "add_time_step": "null",
		"confidence.enabled": `"yes"`, "discussion.prompt": `""`, "no.such.key": "1",
		"confidence.levels": `[{"label":"Yakin","correct":1,"wrong":0}]`,
		"warmup.question":   `{"type":"multiple_choice","text":"a","options":["a","b"],"correct":0}`,
	} {
		if _, err := Resolve(Values{key: json.RawMessage(raw)}); err == nil {
			t.Errorf("%s=%s was accepted", key, raw)
		}
	}
	huge := `[{"label":"Ragu","correct":1,"wrong":0},{"label":"Yakin","correct":3000000000,"wrong":0}]`
	if _, err := Resolve(Values{"confidence.levels": json.RawMessage(huge)}); err == nil {
		t.Error("points that do not fit in the database were accepted")
	}
}

func TestQuestionProblems(t *testing.T) {
	good := Question{Type: "multiple_choice", Text: "Satu?", Options: []string{"a", "b"}, Correct: 2,
		Settings: Values{"time_limit": json.RawMessage("null"), "points.multiplier": json.RawMessage("2")}}
	if err := good.Check(); err != nil {
		t.Errorf("a good question: %v", err)
	}
	missing := func(code string, option int) Problem { return Problem{Code: code, Option: option, Unfinished: true} }
	for name, c := range map[string]struct {
		change func(*Question)
		want   []Problem
	}{
		"new": {func(q *Question) { *q = Question{Type: "multiple_choice"} },
			[]Problem{missing("options_too_few", 0), missing("text_missing", 0), missing("correct_missing", 0)}},
		"empty option":  {func(q *Question) { q.Options = []string{"a", " ", "c", ""} }, []Problem{missing("option_empty", 2), missing("option_empty", 4)}},
		"unknown type":  {func(q *Question) { q.Type = "bluff" }, []Problem{{Code: "type_unknown"}}},
		"seven options": {func(q *Question) { q.Options = strings.Split("abcdefg", "") }, []Problem{{Code: "options_too_many"}}},
		"three for true or false": {func(q *Question) { q.Type, q.Options = "true_false", strings.Split("abc", "") },
			[]Problem{{Code: "options_too_many"}}},
		"correct too high": {func(q *Question) { q.Correct = 3 }, []Problem{{Code: "correct_invalid"}}},
		"correct below 0":  {func(q *Question) { q.Correct = -1 }, []Problem{{Code: "correct_invalid"}}},
		"settings": {func(q *Question) {
			q.Settings = Values{"time_limit": json.RawMessage("4"), "leaderboard.size": json.RawMessage("5"), "nope": json.RawMessage("1")}
		}, []Problem{{Code: "setting_invalid", Setting: "leaderboard.size"}, {Code: "setting_invalid", Setting: "time_limit"}}},
		"many mistakes": {func(q *Question) {
			q.Options = make([]string, 5000)
			q.Settings = Values{}
			for i := range 5000 {
				q.Settings[fmt.Sprintf("%04d", i)+strings.Repeat("é", 5000)] = json.RawMessage("1")
			}
		}, append([]Problem{{Code: "options_too_many"}, missing("option_empty", 1), missing("option_empty", 2), missing("option_empty", 3),
			missing("option_empty", 4), missing("option_empty", 5), missing("option_empty", 6)},
			Problem{Code: "setting_invalid", Setting: "0000" + strings.Repeat("é", 56)})},
	} {
		q := good
		c.change(&q)
		got := q.Problems()
		for i := range got {
			if n := len(got[i].Error()); n == 0 || n > 300 {
				t.Errorf("%s: the explanation of %s has %d bytes", name, got[i].Code, n)
			}
			got[i].detail = ""
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: %+v, want %+v", name, got, c.want)
		}
		if q.Check() == nil {
			t.Errorf("%s: can be played", name)
		}
	}
}

func TestBestRanges(t *testing.T) {
	r, _ := Resolve()
	want := []Range{{0, 40, true}, {40, 67, true}, {67, 100, true}}
	if got := BestRanges(r.ConfidenceLevels); !reflect.DeepEqual(got, want) {
		t.Errorf("defaults: %v", got)
	}
	got := BestRanges([]Level{{"a", 100, 0}, {"b", 90, -10}, {"c", 500, 0}})
	if got[0].Best || got[1].Best || !got[2].Best {
		t.Errorf("dominated levels: %v", got)
	}
}
