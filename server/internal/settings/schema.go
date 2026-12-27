package settings

import (
	"bytes"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

//go:embed defaults.json
var defaultsJSON []byte

// Group is a heading on the settings screen.
type Group struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

// Choice is one value of an enum, with what the host reads.
type Choice struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Definition is everything about one setting. The settings screen is built from it.
type Definition struct {
	Key         string `json:"key"`
	Group       string `json:"group"`
	Common      bool   `json:"common,omitempty"` // shown first, outside "Lanjutan"
	Type        string `json:"type"`
	PerQuestion bool   `json:"per_question,omitempty"`
	Label       string `json:"label"`
	Help        string `json:"help,omitempty"`
	Unit        string `json:"unit,omitempty"` // after a number
	// Of an int, or of the points of a level. Of a text, Max is the most characters.
	Min *int `json:"min,omitempty"`
	Max *int `json:"max,omitempty"`
	// Of a text.
	MayBeEmpty bool `json:"may_be_empty,omitempty"`
	// Of a list of levels.
	MinItems int `json:"min_items,omitempty"`
	MaxItems int `json:"max_items,omitempty"`
	MaxLabel int `json:"max_label,omitempty"`

	Values    []Choice `json:"values,omitempty"`
	NullLabel string   `json:"null_label,omitempty"` // the name of null, when that is allowed
	Start     *int     `json:"start,omitempty"`      // the first number to offer when the default is null
	NotAbove  string   `json:"not_above,omitempty"`  // the key of another int
	// Needs names the setting without which this one does nothing.
	Needs *struct {
		Key string            `json:"key"`
		In  []json.RawMessage `json:"in"`
	} `json:"needs,omitempty"`
	// Warn explains why a value that is allowed can weaken a quiz.
	Warn *struct {
		When json.RawMessage `json:"when"`
		Text string          `json:"text"`
	} `json:"warn,omitempty"`
	Default json.RawMessage `json:"default"`
}

// Preset is a named set of values. Applying one copies them into a quiz, and nothing stays linked.
type Preset struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Help   string `json:"help"`
	Values Values `json:"values"` // only what differs from the defaults
}

var (
	// Presets are the built-in ones, in the order of the settings screen.
	Presets []Preset
	// Groups and Definitions are in the order of the settings screen.
	Groups      []Group
	Definitions []Definition

	definitions = map[string]Definition{}
	defaults    = Values{}
)

func init() {
	var file struct {
		Groups   []Group
		Settings []Definition
		Presets  []Preset
	}
	if err := json.Unmarshal(defaultsJSON, &file); err != nil {
		panic("defaults.json: " + err.Error())
	}
	Groups = file.Groups
	for _, d := range file.Settings {
		clean, problems := check(d, d.Default)
		if len(problems) > 0 {
			panic("defaults.json: " + d.Key + ": " + problems[0].Error())
		}
		d.Default = clean
		Definitions = append(Definitions, d)
		definitions[d.Key] = d
		defaults[d.Key] = clean
	}
	if _, err := Resolve(); err != nil {
		panic("defaults.json: " + err.Error())
	}
	for _, p := range file.Presets {
		clean, err := builtIn(p)
		if err != nil {
			panic("defaults.json: preset " + p.Key + ": " + err.Error())
		}
		Presets = append(Presets, clean)
	}
}

// builtIn returns a preset with its values in the one way they are stored, or the first thing that is wrong with it.
func builtIn(p Preset) (Preset, error) {
	if p.Key == "" || p.Label == "" || p.Help == "" || p.Values == nil {
		return p, errors.New("needs a key, a label, a help text, and values")
	}
	clean, problems := Merge(nil, p.Values)
	if len(problems) > 0 {
		return p, problems[0]
	}
	for key := range p.Values {
		if _, ok := clean[key]; !ok {
			return p, fmt.Errorf("%s is the default", key)
		}
	}
	p.Values = clean
	return p, nil
}

func validate(key string, raw json.RawMessage) error {
	d, ok := definitions[key]
	if !ok {
		return fmt.Errorf("unknown setting %s", key)
	}
	if _, problems := playable(d, raw); len(problems) > 0 {
		return problems[0]
	}
	return nil
}

// check is for what a host saves. It returns the value in the one way it is stored, or what is wrong with it.
func check(d Definition, raw json.RawMessage) (json.RawMessage, []Problem) {
	clean, problems := inspect(d, raw)
	if len(problems) > 0 {
		return nil, problems
	}
	return clean, nil
}

// playable is for what is already stored, in a quiz or in a game that continues after a restart. A limit that came later
// must not stop those, so it only returns the problems that were never allowed.
func playable(d Definition, raw json.RawMessage) (json.RawMessage, []Problem) {
	clean, problems := inspect(d, raw)
	problems = slices.DeleteFunc(problems, func(p Problem) bool { return p.onlySaving })
	if len(problems) > 0 {
		return nil, problems
	}
	return clean, nil
}

// inspect is what check and playable have in common. The value it returns is only good when no problem counts.
func inspect(d Definition, raw json.RawMessage) (json.RawMessage, []Problem) {
	var problems []Problem
	bad := func(p Problem, why string) {
		p.Setting, p.detail = d.Key, d.Key+": "+why
		problems = append(problems, p)
	}
	number := func(p Problem, raw json.RawMessage) (v int) {
		p.onlySaving = p.Level > 0 && (len(raw) == 0 || string(raw) == "null") // points that were left out are 0
		if p.onlySaving || string(raw) == "null" || json.Unmarshal(raw, &v) != nil {
			p.Code = "number_invalid"
			bad(p, "must be a whole number")
		} else if v < *d.Min || v > *d.Max {
			p.Code = "out_of_range"
			bad(p, fmt.Sprintf("must be between %d and %d", *d.Min, *d.Max))
		}
		return v
	}
	if string(raw) == "null" && d.NullLabel != "" {
		return raw, nil
	}
	var clean any
	switch d.Type {
	case "bool":
		var v bool
		if string(raw) == "null" || json.Unmarshal(raw, &v) != nil {
			bad(Problem{Code: "value_invalid"}, "must be true or false")
		}
		clean = v
	case "int":
		clean = number(Problem{}, raw)
	case "enum":
		var v string
		if json.Unmarshal(raw, &v) != nil || !slices.ContainsFunc(d.Values, func(c Choice) bool { return c.Value == v }) {
			var all []string
			for _, c := range d.Values {
				all = append(all, c.Value)
			}
			bad(Problem{Code: "value_invalid"}, "must be one of "+strings.Join(all, ", "))
		}
		clean = v
	case "text":
		var v string
		if json.Unmarshal(raw, &v) != nil {
			bad(Problem{Code: "value_invalid"}, "must be text")
			break
		}
		typed := v
		v = oneLine(v)
		if v == "" && !d.MayBeEmpty {
			v = typed
			unseen := strings.TrimSpace(typed) != "" && utf8.RuneCountInString(typed) <= *d.Max
			bad(Problem{Code: "text_missing", onlySaving: unseen}, "needs a text")
		} else if utf8.RuneCountInString(v) > *d.Max {
			want := "must be text of 1 to %d characters"
			if d.MayBeEmpty {
				want = "must be text of at most %d characters"
			}
			bad(Problem{Code: "text_too_long"}, fmt.Sprintf(want, *d.Max))
		}
		clean = v
	case "levels":
		var in []struct {
			Label          string
			Correct, Wrong json.RawMessage
		}
		if json.Unmarshal(raw, &in) != nil {
			bad(Problem{Code: "value_invalid"}, "must be a list of levels")
			break
		}
		if len(in) < d.MinItems || len(in) > d.MaxItems {
			bad(Problem{Code: "levels_count"}, fmt.Sprintf("needs %d to %d levels", d.MinItems, d.MaxItems))
			break
		}
		levels, names := []Level{}, map[string]bool{}
		for i, l := range in {
			label := oneLine(l.Label)
			at := Problem{Level: i + 1, Field: "label"}
			switch {
			case label == "":
				label = l.Label
				at.Code, at.onlySaving = "label_missing", strings.TrimSpace(label) != ""
				bad(at, "every level needs a label")
			case utf8.RuneCountInString(label) > d.MaxLabel:
				at.Code, at.onlySaving = "label_too_long", true
				bad(at, fmt.Sprintf("a label has at most %d characters", d.MaxLabel))
			case names[strings.ToLower(label)]:
				at.Code, at.onlySaving = "label_twice", true
				bad(at, "two levels have the same label")
			}
			names[strings.ToLower(label)] = true
			levels = append(levels, Level{
				Label:   label,
				Correct: number(Problem{Level: i + 1, Field: "correct"}, l.Correct),
				Wrong:   number(Problem{Level: i + 1, Field: "wrong"}, l.Wrong),
			})
		}
		clean = levels
	case "question":
		var v Question
		if string(raw) == "null" || json.Unmarshal(raw, &v) != nil {
			bad(Problem{Code: "value_invalid"}, "must be a question")
			break
		}
		v.Clean()
		v.Settings = nil // it is played with the settings of the quiz
		v.Image = ""     // only the questions of a quiz can have one
		for _, p := range v.Problems() {
			bad(p, p.detail)
		}
		for _, p := range v.TooLong() {
			p.onlySaving = true
			bad(p, p.detail)
		}
		clean = v
	default:
		bad(Problem{Code: "value_invalid"}, "has unknown type "+d.Type)
	}
	out, err := json.Marshal(clean)
	if err != nil {
		bad(Problem{Code: "value_invalid"}, err.Error())
	}
	return out, problems
}

// oneLine removes what cannot be seen, but keeps the joiners inside emoji and some scripts.
func oneLine(text string) string {
	text = strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) || unicode.IsSpace(r) || r == '\u200c' || r == '\u200d' {
			return r
		}
		return -1
	}, text)), " ")
	if !strings.ContainsFunc(text, func(r rune) bool { return unicode.IsPrint(r) && r != ' ' }) {
		return ""
	}
	return text
}

// value is what applies when only these values are set.
func (v Values) value(key string) json.RawMessage {
	if raw, ok := v[key]; ok {
		return raw
	}
	return defaults[key]
}

// crossed lists the pairs of numbers that are the wrong way round, both of them.
func crossed(v Values) []Problem {
	var list []Problem
	for _, d := range Definitions {
		if d.NotAbove == "" {
			continue
		}
		var low, high *int // stay nil for null and for what is not a number, which is a problem of its own
		if json.Unmarshal(v.value(d.Key), &low) != nil || json.Unmarshal(v.value(d.NotAbove), &high) != nil || low == nil || high == nil || *low <= *high {
			continue
		}
		detail := fmt.Sprintf("%s is above %s", d.Key, d.NotAbove)
		list = append(list, Problem{Code: "above_other", Setting: d.Key, Other: d.NotAbove, detail: detail},
			Problem{Code: "below_other", Setting: d.NotAbove, Other: d.Key, detail: detail})
	}
	return list
}

// Known leaves out settings that this version does not have. They stay stored, for the version that wrote them.
func Known(v Values) Values {
	out := Values{}
	for key, raw := range v {
		if _, ok := definitions[key]; ok {
			out[key] = raw
		}
	}
	return out
}

// Merge returns what to store when a host sends these values: only what differs from the defaults. Where a value
// cannot be used, it returns a problem and keeps what is stored. A stored value that is sent back as it was is no
// problem as long as it can be played, although it could not be saved today. A setting that is not sent goes back to its default.
func Merge(stored, sent Values) (Values, []Problem) {
	next, problems := Values{}, []Problem{}
	keep := func(key string) {
		delete(next, key)
		if raw, ok := stored[key]; ok {
			next[key] = raw
		}
	}
	for key := range stored {
		if _, ok := definitions[key]; !ok {
			keep(key)
		}
	}
	unknown := ""
	for key := range sent {
		if _, ok := definitions[key]; !ok && (unknown == "" || key < unknown) {
			unknown = key
		}
	}
	if unknown != "" {
		problems = append(problems, Problem{Code: "setting_unknown", Setting: short(unknown), detail: "unknown setting " + short(unknown)})
	}
	for _, d := range Definitions {
		raw, ok := sent[d.Key]
		if !ok {
			continue
		}
		clean, wrong := check(d, raw)
		if len(wrong) > 0 && unchanged(d, stored[d.Key], raw) {
			keep(d.Key)
			continue
		}
		problems = append(problems, wrong...)
		if len(wrong) > 0 {
			keep(d.Key)
		} else if !bytes.Equal(clean, d.Default) {
			next[d.Key] = clean
		}
	}
	pairs := crossed(next)
	for _, p := range pairs {
		keep(p.Setting)
		if !slices.ContainsFunc(problems, func(other Problem) bool { return other.Setting == p.Setting }) {
			problems = append(problems, p)
		}
	}
	return next, problems
}

// unchanged tells whether a value that can be played is sent back as it is stored.
func unchanged(d Definition, stored, sent json.RawMessage) bool {
	if stored == nil {
		return false
	}
	was, wrong := playable(d, stored)
	is, alsoWrong := playable(d, sent)
	return len(wrong)+len(alsoWrong) == 0 && bytes.Equal(was, is)
}

// Tidy writes known values the way they are saved, and leaves those that cannot be used as they are.
func Tidy(stored Values) Values {
	out := Known(stored)
	for key, raw := range out {
		if clean, wrong := playable(definitions[key], raw); len(wrong) == 0 {
			out[key] = clean
		}
	}
	return out
}

// Usable leaves out what this version does not know or cannot use, so the defaults apply there.
func Usable(stored Values) Values {
	tidy := Tidy(stored)
	usable, problems := Merge(tidy, tidy)
	for _, p := range problems {
		delete(usable, p.Setting)
	}
	return usable
}

// Check lists what keeps values that are already stored from being played. It is never nil.
func Check(stored Values) []Problem {
	_, problems := Merge(stored, Known(stored))
	return problems
}

// Revision stands for the values, so two windows can tell whether they started from the same ones.
func Revision(v Values) (string, error) {
	same := map[string]any{}
	for key, raw := range v {
		if clean, wrong := playable(definitions[key], raw); len(wrong) == 0 {
			raw = clean
		}
		dec := json.NewDecoder(bytes.NewReader(raw)) // the database changes spaces and the order of keys
		dec.UseNumber()
		var value any
		if err := dec.Decode(&value); err != nil {
			return "", err
		}
		same[key] = value
	}
	raw, err := json.Marshal(same)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:16]), nil
}

// Advice is a warning about values that are allowed.
type Advice struct {
	Setting string `json:"setting"`
	// Code is "warn" for the text in the definition, "never_best" for a level that is never the best choice, and
	// "guess_pays" when guessing at the highest level is the best choice in a question with this many options.
	Code    string `json:"code"`
	Level   int    `json:"level,omitempty"` // 1 is the first
	Options int    `json:"options,omitempty"`
}

// Advise looks at the values that can be used, and leaves the others out. The ranges belong to the levels in use.
func Advise(stored Values) (advice []Advice, ranges []Range, err error) {
	usable := Usable(stored)
	advice = []Advice{}
	r, err := Resolve(usable)
	if err != nil {
		return nil, nil, err
	}
	for _, d := range Definitions {
		if d.Warn != nil && bytes.Equal(usable.value(d.Key), d.Warn.When) && usable.used(d) {
			advice = append(advice, Advice{Setting: d.Key, Code: "warn"})
		}
	}
	ranges = BestRanges(r.ConfidenceLevels)
	const levels = "confidence.levels"
	if usable.used(definitions[levels]) {
		for i, one := range ranges {
			if !one.Best {
				advice = append(advice, Advice{Setting: levels, Code: "never_best", Level: i + 1})
			}
		}
		if n := guessPays(r.ConfidenceLevels); n > 0 {
			advice = append(advice, Advice{Setting: levels, Code: "guess_pays", Level: len(ranges), Options: n})
		}
	}
	return advice, ranges, nil
}

func (v Values) used(d Definition) bool {
	return d.Needs == nil || slices.ContainsFunc(d.Needs.In, func(one json.RawMessage) bool { return bytes.Equal(one, v.value(d.Needs.Key)) })
}

// guessPays returns the most options that a question can have while a blind guess does best at the highest level, or 0.
func guessPays(levels []Level) int {
	most := 0
	for _, size := range Types {
		most = max(most, size.Max)
	}
	for n := most; n > 1; n-- {
		worth := func(l Level) int { return l.Correct + (n-1)*l.Wrong } // times n
		last := len(levels) - 1
		if !slices.ContainsFunc(levels[:last], func(l Level) bool { return worth(l) >= worth(levels[last]) }) {
			return n
		}
	}
	return 0
}

// Change is a setting that differs from its default, for a short summary. It never has the text of a question,
// because the start page may be on the projector.
type Change struct {
	Label string `json:"label"`
	// At most one of these. None when the value takes more than a few words.
	Value  string `json:"value,omitempty"`
	On     *bool  `json:"on,omitempty"`
	Number *int   `json:"number,omitempty"`
	Unit   string `json:"unit,omitempty"` // of the number
}

func Changes(stored Values) []Change {
	usable := Usable(stored)
	list := []Change{}
	for _, d := range Definitions {
		raw, ok := usable[d.Key]
		if !ok {
			continue
		}
		c := Change{Label: d.Label}
		var text string
		var n int
		switch {
		case string(raw) == "null":
			c.Value = d.NullLabel
		case d.Type == "bool":
			on := string(raw) == "true"
			c.On = &on
		case d.Type == "int" && json.Unmarshal(raw, &n) == nil:
			c.Number, c.Unit = &n, d.Unit
		case d.Type == "enum" && json.Unmarshal(raw, &text) == nil:
			c.Value = d.Values[slices.IndexFunc(d.Values, func(one Choice) bool { return one.Value == text })].Label
		}
		list = append(list, c)
	}
	return list
}
