package settings

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func raw(s string) json.RawMessage { return json.RawMessage(s) }

// The settings screen has nothing of its own to fall back on.
func TestEveryDefinitionCanBeShown(t *testing.T) {
	types := []string{"bool", "int", "enum", "text", "levels", "question"}
	order := -1
	for _, d := range Definitions {
		bad := func(why string) { t.Errorf("%s %s", d.Key, why) }
		if d.Label == "" || !slices.Contains(types, d.Type) {
			bad("has no label or an unknown type")
		}
		at := slices.IndexFunc(Groups, func(g Group) bool { return g.Key == d.Group && g.Label != "" })
		if at < order {
			bad("is not with the rest of its group, or has no group")
		}
		order = max(order, at)
		for _, c := range d.Values {
			if c.Label == "" {
				bad("has a value without a label")
			}
		}
		if (d.Type == "int" || d.Type == "levels") && (d.Min == nil || d.Max == nil) || d.Type == "text" && d.Max == nil {
			bad("has no range")
		}
		if d.Type == "levels" && (d.MinItems < 2 || d.MaxItems < d.MinItems || d.MaxLabel == 0) {
			bad("does not say how many levels there can be")
		}
		if string(d.Default) == "null" && d.Type == "int" {
			if d.Start == nil {
				bad("has no number to begin with")
			} else if _, problems := check(d, raw(fmt.Sprint(*d.Start))); len(problems) > 0 {
				bad("begins with a number that it refuses")
			}
		}
		if d.Needs != nil {
			other, ok := definitions[d.Needs.Key]
			if !ok || len(d.Needs.In) == 0 {
				bad("needs a setting that does not exist")
			}
			for _, one := range d.Needs.In {
				if _, problems := check(other, one); len(problems) > 0 {
					bad("needs a value that does not exist")
				}
			}
		}
		if d.Warn != nil {
			if _, problems := check(d, d.Warn.When); len(problems) > 0 || d.Warn.Text == "" {
				bad("warns about a value that does not exist, or without a text")
			}
		}
		if d.NotAbove != "" && definitions[d.NotAbove].Type != "int" {
			bad("is compared with something that is not a number")
		}
	}
	if !slices.ContainsFunc(Definitions, func(d Definition) bool { return d.Common }) {
		t.Error("no setting is shown first")
	}
}

// The server does not start with a wrong one, so this is about what a check of the values does not see.
func TestBuiltInPresets(t *testing.T) {
	seen := map[string]bool{}
	for _, p := range Presets {
		if seen[p.Key] || seen[p.Label] {
			t.Errorf("%s: its key or label is there twice", p.Key)
		}
		seen[p.Key], seen[p.Label] = true, true
		if advice, _, err := Advise(p.Values); err != nil || len(advice) > 0 {
			t.Errorf("%s weakens a quiz: %+v, %v", p.Key, advice, err)
		}
		for key := range p.Values {
			if typ := definitions[key].Type; typ == "text" || typ == "question" {
				t.Errorf("%s replaces the host's own words in %s", p.Key, key)
			}
		}
	}
	if len(Presets) == 0 || len(Presets[0].Values) != 0 {
		t.Error("the defaults have no name")
	}
	good := Preset{Key: "x", Label: "X", Help: "x.", Values: Values{"time_limit": raw("60")}}
	if _, err := builtIn(good); err != nil {
		t.Error(err)
	}
	for name, values := range map[string]Values{
		"unknown": {"baru": raw("1")}, "out of range": {"time_limit": raw("4")}, "the default": {"time_limit": raw("30")},
		"crossed": {"discussion.suggest_min": raw("90")}, "missing": nil,
	} {
		bad := good
		bad.Values = values
		if _, err := builtIn(bad); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	good.Label = ""
	if _, err := builtIn(good); err == nil {
		t.Error("accepted without a label")
	}
}

func TestMerge(t *testing.T) {
	stored := Values{"time_limit": raw("45"), "nanti.saja": raw(`"x"`)}
	level := func(label, correct, wrong string) string {
		return fmt.Sprintf(`{"label":%q,"correct":%s,"wrong":%s}`, label, correct, wrong)
	}
	long := strings.Repeat("é", definitions["confidence.levels"].MaxLabel)
	for name, c := range map[string]struct {
		sent     string
		want     string // besides nanti.saja
		problems string
	}{
		"nothing":            {`{}`, `{}`, `[]`},
		"defaults":           {`{"time_limit":30,"tie_break":"answer_time","auto_advance":null}`, `{}`, `[]`},
		"good beside bad":    {`{"time_limit":4,"leaderboard.size":7}`, `{"leaderboard.size":7,"time_limit":45}`, `[{"code":"out_of_range","setting":"time_limit"}]`},
		"bad without stored": {`{"add_time_step":""}`, `{}`, `[{"code":"number_invalid","setting":"add_time_step"}]`},
		"not whole":          {`{"time_limit":7.5}`, `{"time_limit":45}`, `[{"code":"number_invalid","setting":"time_limit"}]`},
		"null":               {`{"time_limit":null,"add_time_step":null,"podium.enabled":null}`, `{"time_limit":null}`, `[{"code":"number_invalid","setting":"add_time_step"},{"code":"value_invalid","setting":"podium.enabled"}]`},
		"wrong types":        {`{"tie_break":"coin","discussion.prompt":5,"confidence.levels":"x","warmup.question":[]}`, `{}`, `[{"code":"value_invalid","setting":"confidence.levels"},{"code":"value_invalid","setting":"tie_break"},{"code":"value_invalid","setting":"warmup.question"},{"code":"value_invalid","setting":"discussion.prompt"}]`},
		"unknown":            {`{"zzz":1,"aaa":1,"time_limit":50}`, `{"time_limit":50}`, `[{"code":"setting_unknown","setting":"aaa"}]`},
		"crossed": {`{"discussion.suggest_min":80,"time_limit":50}`, `{"time_limit":50}`,
			`[{"code":"above_other","setting":"discussion.suggest_min","other":"discussion.suggest_max"},{"code":"below_other","setting":"discussion.suggest_max","other":"discussion.suggest_min"}]`},
		"both moved": {`{"discussion.suggest_min":80,"discussion.suggest_max":90}`, `{"discussion.suggest_max":90,"discussion.suggest_min":80}`, `[]`},
		"crossed because the other is bad": {`{"discussion.suggest_min":80,"discussion.suggest_max":900}`, `{}`,
			`[{"code":"out_of_range","setting":"discussion.suggest_max"},{"code":"above_other","setting":"discussion.suggest_min","other":"discussion.suggest_max"}]`},
		"texts":      {`{"discussion.prompt":" Ayo \n\u0000diskusi\u202e 👩‍🏫 "}`, `{"discussion.prompt":"Ayo diskusi 👩‍🏫"}`, `[]`},
		"empty text": {`{"discussion.prompt":"\u200d "}`, `{}`, `[{"code":"text_missing","setting":"discussion.prompt"}]`},
		"may be empty": {`{"join.student_id":"optional","join.student_id_label":" ","join.student_id_hint":"\u200d "}`, `{"join.student_id":"optional","join.student_id_hint":""}`,
			`[{"code":"text_missing","setting":"join.student_id_label"}]`},
		"long text": {`{"discussion.prompt":"` + strings.Repeat("x", 201) + `"}`, `{}`, `[{"code":"text_too_long","setting":"discussion.prompt"}]`},
		"levels":    {`{"confidence.levels":[` + level(" "+long+" ", "1", "0") + `,` + level("B", "2", "-1") + `]}`, `{"confidence.levels":[` + level(long, "1", "0") + `,` + level("B", "2", "-1") + `]}`, `[]`},
		"bad levels": {`{"confidence.levels":[` + level(long+"x", `""`, "0") + `,` + level("a", "1", "-5001") + `,` + level("A ", "1", "1") + `,{}]}`, `{}`,
			`[{"code":"label_too_long","setting":"confidence.levels","level":1,"field":"label"},{"code":"number_invalid","setting":"confidence.levels","level":1,"field":"correct"},` +
				`{"code":"out_of_range","setting":"confidence.levels","level":2,"field":"wrong"},{"code":"label_twice","setting":"confidence.levels","level":3,"field":"label"},` +
				`{"code":"label_missing","setting":"confidence.levels","level":4,"field":"label"},{"code":"number_invalid","setting":"confidence.levels","level":4,"field":"correct"},` +
				`{"code":"number_invalid","setting":"confidence.levels","level":4,"field":"wrong"}]`},
		"five levels": {`{"confidence.levels":[{},{},{},{},{}]}`, `{}`, `[{"code":"levels_count","setting":"confidence.levels"}]`},
		"warm-up": {`{"warmup.question":{"type":"true_false","text":"Uji","options":["B","S"],"correct":1,"explanation":"","image":"x.png","settings":{"time_limit":9}}}`,
			`{"warmup.question":{"type":"true_false","text":"Uji","options":["B","S"],"correct":1,"explanation":""}}`, `[]`},
		"bad warm-up": {`{"warmup.question":{"type":"true_false","text":"` + strings.Repeat("x", Longest.Text+1) + `","options":["B",""],"correct":0}}`, `{}`,
			`[{"code":"option_empty","option":2,"setting":"warmup.question"},{"code":"correct_missing","setting":"warmup.question"},{"code":"text_too_long","setting":"warmup.question"}]`},
	} {
		var sent, want Values
		if err := json.Unmarshal([]byte(c.sent), &sent); err != nil {
			t.Fatal(name, err)
		}
		_ = json.Unmarshal([]byte(c.want), &want)
		want["nanti.saja"] = raw(`"x"`)
		next, problems := Merge(stored, sent)
		got, _ := json.Marshal(next)
		list, _ := json.Marshal(problems)
		wanted, _ := json.Marshal(want)
		if string(got) != string(wanted) || string(list) != c.problems {
			t.Errorf("%s:\ngot  %s\n     %s\nwant %s\n     %s", name, got, list, wanted, c.problems)
		}
		if again, _ := Merge(next, sent); !reflect.DeepEqual(again, next) {
			t.Errorf("%s: a repeated save stores something else: %s", name, again)
		}
		if _, err := Resolve(Known(next)); err != nil {
			t.Errorf("%s: cannot be played: %v", name, err)
		}
	}
}

// What a range allowed before must not make the page unusable.
func TestStoredValuesThatAreNoLongerRight(t *testing.T) {
	stored := Values{"time_limit": raw("9999"), "baru": raw("1"), "discussion.show_distribution": raw("true")}
	if problems := Check(stored); len(problems) != 1 || problems[0].Setting != "time_limit" {
		t.Errorf("problems %+v", problems)
	}
	if advice, ranges, err := Advise(stored); err != nil || len(advice) != 1 || len(ranges) != 3 {
		t.Errorf("advice %+v, %v, %v", advice, ranges, err)
	}
	if next, _ := Merge(stored, Values{"time_limit": raw("9999")}); string(next["time_limit"]) != "9999" {
		t.Errorf("a value that is still wrong is not touched: %v", next)
	}
	if next, _ := Merge(stored, Values{}); len(next) != 1 {
		t.Errorf("and a reset removes it: %v", next)
	}
}

// Everything here could be saved in a quiz or a game before the settings screen came with stricter limits.
func TestOldValuesStayPlayable(t *testing.T) {
	level := func(label string) string { return `{"label":"` + label + `","correct":400,"wrong":0}` }
	long := level(strings.Repeat("x", definitions["confidence.levels"].MaxLabel+1))
	for name, c := range map[string]struct{ key, value, code string }{
		"long label":      {"confidence.levels", `[` + long + `,` + level("b") + `]`, "label_too_long"},
		"same label":      {"confidence.levels", `[` + level("Yakin") + `,` + level("yakin ") + `]`, "label_twice"},
		"unseen label":    {"confidence.levels", `[` + level("\u200d") + `,` + level("b") + `]`, "label_missing"},
		"points left out": {"confidence.levels", `[{"label":"a","correct":400},` + level("b") + `]`, "number_invalid"},
		"unseen text":     {"discussion.prompt", `"\u200d"`, "text_missing"},
		"long warm-up":    {"warmup.question", `{"type":"true_false","text":"` + strings.Repeat("x", Longest.Text+1) + `","options":["B","S"],"correct":1,"explanation":""}`, "text_too_long"},
	} {
		old := Values{c.key: raw(c.value), "time_limit": raw("45")}
		if _, err := Resolve(old); err != nil {
			t.Errorf("%s: cannot be played: %v", name, err)
		}
		if problems := Check(old); len(problems) > 0 {
			t.Errorf("%s: called broken: %+v", name, problems)
		}
		if usable := Usable(old); len(usable) != 2 || len(Changes(old)) != 2 {
			t.Errorf("%s: not in use: %v", name, usable)
		}
		if _, _, err := Advise(old); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		// The page sends it back with every other change.
		sent := Tidy(old)
		sent["time_limit"] = raw("50")
		next, problems := Merge(old, sent)
		if len(problems) > 0 || string(next["time_limit"]) != "50" {
			t.Errorf("%s: another setting is not saved: %v, %+v", name, next, problems)
		}
		if a, _ := Revision(Values{c.key: next[c.key]}); a == "" {
			t.Errorf("%s: no revision", name)
		} else if b, _ := Revision(Values{c.key: old[c.key]}); a != b {
			t.Errorf("%s: became %s", name, next[c.key])
		}
		// A host who writes it now is told what is wrong.
		if _, problems := Merge(nil, Values{c.key: raw(c.value)}); len(problems) != 1 || problems[0].Code != c.code {
			t.Errorf("%s: %+v, want %s", name, problems, c.code)
		}
	}
	// Changing an old value brings the new limits.
	old := Values{"confidence.levels": raw(`[` + long + `,` + level("b") + `]`)}
	if next, problems := Merge(old, Values{"confidence.levels": raw(`[` + long + `,` + level("c") + `]`)}); len(problems) != 1 || !reflect.DeepEqual(next, old) {
		t.Errorf("%v, %+v", next, problems)
	}
	if got := Tidy(Values{"confidence.levels": raw(`[{"label":"a","correct":1},` + level("b") + `]`)})["confidence.levels"]; !strings.Contains(string(got), `"correct":1,"wrong":0`) {
		t.Errorf("the page gets %s, want every field", got)
	}
}

func TestAdvice(t *testing.T) {
	levels := func(points ...[2]int) Values {
		var list []Level
		for i, p := range points {
			list = append(list, Level{fmt.Sprint(i), p[0], p[1]})
		}
		out, _ := json.Marshal(list)
		return Values{"confidence.levels": out}
	}
	with := func(v Values, key, value string) Values { v[key] = raw(value); return v }
	flat := [][2]int{{400, 0}, {700, 0}, {1000, 0}}
	for name, c := range map[string]struct {
		values Values
		want   []Advice
	}{
		"defaults":           {nil, []Advice{}},
		"no minus":           {levels(flat...), []Advice{{"confidence.levels", "never_best", 1, 0}, {"confidence.levels", "never_best", 2, 0}, {"confidence.levels", "guess_pays", 3, 6}}},
		"off":                {with(levels(flat...), "confidence.enabled", "false"), []Advice{}},
		"two options":        {levels([2]int{400, 0}, [2]int{1000, -500}), []Advice{{"confidence.levels", "guess_pays", 2, 2}}},
		"exactly even":       {levels([2]int{400, 0}, [2]int{1000, -600}), []Advice{}},
		"middle never":       {levels([2]int{400, 0}, [2]int{410, -300}, [2]int{1000, -800}), []Advice{{"confidence.levels", "never_best", 2, 0}}},
		"distribution":       {Values{"discussion.show_distribution": raw("true")}, []Advice{{Setting: "discussion.show_distribution", Code: "warn"}}},
		"without discussion": {Values{"discussion.show_distribution": raw("true"), "discussion.enabled": raw("false")}, []Advice{}},
	} {
		if got, _, err := Advise(c.values); err != nil || !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: %+v, %v, want %+v", name, got, err, c.want)
		}
	}
}

func TestRevisionDoesNotDependOnHowItIsWritten(t *testing.T) {
	a, _ := Revision(Values{"confidence.levels": raw(`[{"label":"a<","correct":1,"wrong":0},{"label":"b","correct":2,"wrong":0}]`), "x": raw(`{"b":1,"a":2}`)})
	b, _ := Revision(Values{"x": raw(`{ "a": 2, "b": 1 }`), "confidence.levels": raw(`[{"wrong":0,"label":"a\u003c","correct":1}, {"label":"b","wrong":0,"correct":2}]`)})
	none, _ := Revision(nil)
	empty, _ := Revision(Values{})
	if a != b || none != empty || a == none {
		t.Errorf("%s %s %s %s", a, b, none, empty)
	}
}

func TestChanges(t *testing.T) {
	got, _ := json.Marshal(Changes(Values{
		"confidence.enabled": raw("false"), "time_limit": raw("null"), "add_time_step": raw("20"), "leaderboard.show": raw(`"never"`), "leaderboard.size": raw("8"),
		"warmup.question": raw(`{"type":"true_false","text":"Rahasia","options":["B","S"],"correct":1,"explanation":""}`), "podium.enabled": raw("true"), "x": raw("1"), "join.max_players": raw("0"),
	}))
	want := `[{"label":"Tanya keyakinan","on":false},{"label":"Batas waktu","value":"Tanpa batas"},{"label":"Tambahan waktu","number":20,"unit":"detik"},{"label":"Isi soal pemanasan"},` +
		`{"label":"Tampilkan papan peringkat","value":"Tidak pernah"},{"label":"Jumlah nama di papan peringkat","number":8}]`
	if string(got) != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}
