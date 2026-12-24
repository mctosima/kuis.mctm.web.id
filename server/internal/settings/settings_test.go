package settings

import (
	"encoding/json"
	"reflect"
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
	if CheckOverrides(Values{"leaderboard.size": json.RawMessage("5")}) == nil {
		t.Error("a quiz-wide setting was accepted on a question")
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
