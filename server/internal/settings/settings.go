// Package settings owns every gameplay rule. The defaults and their allowed
// ranges live in defaults.json; nothing here or in the game repeats a value.
package settings

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
)

//go:embed defaults.json
var defaultsJSON []byte

// Level is one confidence choice, ordered from least to most sure.
type Level struct {
	Label   string `json:"label"`
	Correct int    `json:"correct"`
	Wrong   int    `json:"wrong"`
}

// Values holds raw settings by key, as written in a quiz file.
type Values map[string]json.RawMessage

// Question is quiz content. Correct is 1-based, matching the paste format.
type Question struct {
	Type        string   `json:"type"`
	Text        string   `json:"text"`
	Options     []string `json:"options"`
	Correct     int      `json:"correct"`
	Explanation string   `json:"explanation"`
	Settings    Values   `json:"settings,omitempty"`
}

// Rules is the resolved form of every setting. A nil pointer means the
// "no limit", "off" or "same as" choice named by null_label in defaults.json.
type Rules struct {
	ConfidenceEnabled    bool     `json:"confidence.enabled"`
	ConfidenceLevels     []Level  `json:"confidence.levels"`
	ConfidenceOnTimeout  string   `json:"confidence.on_timeout"`
	PointsCorrect        int      `json:"points.correct"`
	PointsWrong          int      `json:"points.wrong"`
	Multiplier           int      `json:"points.multiplier"`
	SpeedBonusMax        int      `json:"speed_bonus.max"`
	FloorAtZero          bool     `json:"score.floor_at_zero"`
	TieBreak             string   `json:"tie_break"`
	TimeLimit            *int     `json:"time_limit"`
	AddTimeStep          int      `json:"add_time_step"`
	CloseWhenAllAnswered bool     `json:"close_when_all_answered"`
	AutoAdvance          *int     `json:"auto_advance"`
	WarmupEnabled        bool     `json:"warmup.enabled"`
	WarmupQuestion       Question `json:"warmup.question"`
	DiscussionEnabled    bool     `json:"discussion.enabled"`
	SuggestMin           int      `json:"discussion.suggest_min"`
	SuggestMax           int      `json:"discussion.suggest_max"`
	DiscussionDuration   *int     `json:"discussion.duration"`
	DiscussionPrompt     string   `json:"discussion.prompt"`
	ShowDistribution     bool     `json:"discussion.show_distribution"`
	RevoteScoring        string   `json:"revote.scoring"`
	RevoteTimeLimit      *int     `json:"revote.time_limit"`
	QuestionOnPhone      bool     `json:"question_on_phone"`
	ShuffleQuestions     bool     `json:"shuffle_questions"`
	ShuffleOptions       string   `json:"shuffle_options"`
	RevealCorrect        string   `json:"reveal.correct_answer"`
	RevealExplanation    bool     `json:"reveal.explanation"`
	LeaderboardShow      string   `json:"leaderboard.show"`
	LeaderboardSize      int      `json:"leaderboard.size"`
	PodiumEnabled        bool     `json:"podium.enabled"`
	PhoneShowRank        bool     `json:"phone.show_rank"`
	JoinLate             string   `json:"join.late"`
	JoinMaxPlayers       *int     `json:"join.max_players"`
}

type definition struct {
	Key         string          `json:"key"`
	Type        string          `json:"type"`
	PerQuestion bool            `json:"per_question"`
	Min         *int            `json:"min"`
	Max         *int            `json:"max"`
	Values      []string        `json:"values"`
	NullLabel   string          `json:"null_label"`
	Default     json.RawMessage `json:"default"`
}

var (
	definitions = map[string]definition{}
	defaults    = Values{}
)

func init() {
	var file struct{ Settings []definition }
	if err := json.Unmarshal(defaultsJSON, &file); err != nil {
		panic("defaults.json: " + err.Error())
	}
	for _, d := range file.Settings {
		definitions[d.Key] = d
		defaults[d.Key] = d.Default
	}
	if _, err := Resolve(); err != nil {
		panic("defaults.json: " + err.Error())
	}
}

// Resolve merges layers over the Khuizzz defaults; later layers win.
func Resolve(layers ...Values) (Rules, error) {
	merged := maps.Clone(defaults)
	for _, layer := range layers {
		maps.Copy(merged, layer)
	}
	for _, key := range slices.Sorted(maps.Keys(merged)) {
		if err := validate(key, merged[key]); err != nil {
			return Rules{}, err
		}
	}
	raw, err := json.Marshal(merged)
	if err != nil {
		return Rules{}, err
	}
	var r Rules
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&r); err != nil {
		return Rules{}, err
	}
	if r.SuggestMin > r.SuggestMax {
		return Rules{}, fmt.Errorf("discussion.suggest_min is above discussion.suggest_max")
	}
	return r, nil
}

func validate(key string, raw json.RawMessage) error {
	d, ok := definitions[key]
	if !ok {
		return fmt.Errorf("unknown setting %s", key)
	}
	bad := func(why string) error { return fmt.Errorf("%s: %s", key, why) }
	if string(raw) == "null" {
		if d.NullLabel == "" {
			return bad("needs a value")
		}
		return nil
	}
	switch d.Type {
	case "bool":
		var v bool
		if json.Unmarshal(raw, &v) != nil {
			return bad("must be true or false")
		}
	case "int":
		var v int
		if json.Unmarshal(raw, &v) != nil {
			return bad("must be a whole number")
		}
		if v < *d.Min || v > *d.Max {
			return bad(fmt.Sprintf("must be between %d and %d", *d.Min, *d.Max))
		}
	case "enum":
		var v string
		if json.Unmarshal(raw, &v) != nil || !slices.Contains(d.Values, v) {
			return bad("must be one of " + strings.Join(d.Values, ", "))
		}
	case "text":
		var v string
		if json.Unmarshal(raw, &v) != nil || strings.TrimSpace(v) == "" || len([]rune(v)) > *d.Max {
			return bad(fmt.Sprintf("must be text of 1 to %d characters", *d.Max))
		}
	case "levels":
		var v []Level
		if json.Unmarshal(raw, &v) != nil || len(v) < 2 || len(v) > 4 {
			return bad("needs 2 to 4 levels")
		}
		for _, l := range v {
			if strings.TrimSpace(l.Label) == "" {
				return bad("every level needs a label")
			}
			if min(l.Correct, l.Wrong) < *d.Min || max(l.Correct, l.Wrong) > *d.Max {
				return bad(fmt.Sprintf("points must be between %d and %d", *d.Min, *d.Max))
			}
		}
	case "question":
		var v Question
		if json.Unmarshal(raw, &v) != nil {
			return bad("must be a question")
		}
		if err := v.Check(); err != nil {
			return bad(err.Error())
		}
	default:
		return bad("has unknown type " + d.Type)
	}
	return nil
}

// Size is how many options a question type needs.
type Size struct {
	Min int `json:"min"`
	Max int `json:"max"`
}

// Types are the question types that a game can play.
var Types = map[string]Size{
	"multiple_choice": {Min: 2, Max: 6},
	"true_false":      {Min: 2, Max: 2},
}

// Problem is one thing in a question that keeps it from being played.
type Problem struct {
	Code    string `json:"code"`
	Option  int    `json:"option,omitempty"`  // 1 is the first, like Question.Correct
	Setting string `json:"setting,omitempty"` // the key
	// Unfinished means that something is still missing. Anything else is a value
	// that is never right.
	Unfinished bool `json:"-"`
	detail     string
}

func (p Problem) Error() string { return p.detail }

// Problems lists what is wrong with the content of a question. The question comes
// from a browser, so the list stays short whatever is in it: only as many options
// are looked at as the type can have, and settings that do not belong on a
// question are one problem together.
func (q Question) Problems() []Problem {
	var list []Problem
	missing := func(code string, option int, detail string) {
		list = append(list, Problem{Code: code, Option: option, Unfinished: true, detail: detail})
	}
	wrong := func(code, setting, detail string) {
		list = append(list, Problem{Code: code, Setting: setting, detail: detail})
	}
	size, known := Types[q.Type]
	n := len(q.Options)
	needs := fmt.Sprintf("%s needs %d to %d options", q.Type, size.Min, size.Max)
	if size.Min == size.Max {
		needs = fmt.Sprintf("%s needs exactly %d options", q.Type, size.Min)
	}
	switch {
	case !known:
		wrong("type_unknown", "", fmt.Sprintf("unsupported question type %q", short(q.Type)))
	case n < size.Min:
		missing("options_too_few", 0, needs)
	case n > size.Max:
		wrong("options_too_many", "", needs)
	}
	if strings.TrimSpace(q.Text) == "" {
		missing("text_missing", 0, "needs a text")
	}
	for i, o := range q.Options[:min(n, size.Max)] {
		if strings.TrimSpace(o) == "" {
			missing("option_empty", i+1, "has an empty option")
		}
	}
	switch between := fmt.Sprintf("correct must be between 1 and %d", n); {
	case q.Correct == 0:
		missing("correct_missing", 0, between)
	case q.Correct < 0 || q.Correct > n:
		wrong("correct_invalid", "", between)
	}
	var own, foreign []string
	for key := range q.Settings {
		if definitions[key].PerQuestion {
			own = append(own, key)
		} else if len(foreign) == 0 || key < foreign[0] {
			foreign = []string{key} // always the same one
		}
	}
	for _, key := range foreign {
		wrong("setting_invalid", short(key), short(key)+" cannot be set on a question")
	}
	slices.Sort(own)
	for _, key := range own {
		if err := validate(key, q.Settings[key]); err != nil {
			wrong("setting_invalid", key, err.Error())
		}
	}
	return list
}

// short keeps a name that someone else made up from filling an answer.
func short(name string) string {
	const longest = 60
	r := []rune(name[:min(len(name), 4*longest)])
	return string(r[:min(len(r), longest)])
}

// Check reports the first problem.
func (q Question) Check() error {
	if list := q.Problems(); len(list) > 0 {
		return list[0]
	}
	return nil
}

// Range is the chance of being right, in percent, for which a level pays best.
type Range struct {
	From int  `json:"from"`
	To   int  `json:"to"`
	Best bool `json:"best"` // false when the level is never the best choice
}

// BestRanges tells players and hosts when each confidence level pays off.
func BestRanges(levels []Level) []Range {
	out := make([]Range, len(levels))
	for i, a := range levels {
		lo, hi := 0.0, 1.0
		for j, b := range levels {
			if i == j {
				continue
			}
			// a wins when p*slope + gap >= 0.
			slope := float64((a.Correct - a.Wrong) - (b.Correct - b.Wrong))
			gap := float64(a.Wrong - b.Wrong)
			switch {
			case slope > 0:
				lo = max(lo, -gap/slope)
			case slope < 0:
				hi = min(hi, -gap/slope)
			case gap < 0:
				hi = -1
			}
		}
		if hi > lo {
			out[i] = Range{From: int(lo*100 + 0.5), To: int(hi*100 + 0.5), Best: true}
		}
	}
	return out
}
