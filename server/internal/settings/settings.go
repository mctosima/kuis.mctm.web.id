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

// CheckOverrides rejects settings that cannot be changed for one question.
func CheckOverrides(v Values) error {
	for key := range v {
		if d, ok := definitions[key]; !ok || !d.PerQuestion {
			return fmt.Errorf("%s cannot be set on a question", key)
		}
	}
	return nil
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

// Check validates question content.
func (q Question) Check() error {
	switch q.Type {
	case "multiple_choice":
		if len(q.Options) < 2 || len(q.Options) > 6 {
			return fmt.Errorf("needs 2 to 6 options")
		}
	case "true_false":
		if len(q.Options) != 2 {
			return fmt.Errorf("true_false needs exactly 2 options")
		}
	default:
		return fmt.Errorf("unsupported question type %q", q.Type)
	}
	if strings.TrimSpace(q.Text) == "" {
		return fmt.Errorf("needs a text")
	}
	for _, o := range q.Options {
		if strings.TrimSpace(o) == "" {
			return fmt.Errorf("has an empty option")
		}
	}
	if q.Correct < 1 || q.Correct > len(q.Options) {
		return fmt.Errorf("correct must be between 1 and %d", len(q.Options))
	}
	return CheckOverrides(q.Settings)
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
