// Package settings owns every gameplay rule. The defaults and their allowed
// ranges live in defaults.json; nothing here or in the game repeats a value.
package settings

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strings"
	"unicode/utf8"
)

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
	Image       string   `json:"image,omitempty"` // the key of a stored image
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
	StudentID            string   `json:"join.student_id"`
	StudentIDLabel       string   `json:"join.student_id_label"`
	StudentIDHint        string   `json:"join.student_id_hint"`
	JoinLate             string   `json:"join.late"`
	JoinMaxPlayers       *int     `json:"join.max_players"`
	GradeRound           string   `json:"report.grade_round"`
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
	if list := crossed(merged); len(list) > 0 {
		return Rules{}, list[0]
	}
	return r, nil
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

// Problem is one thing in a question that keeps it from being played, or in a setting that keeps it from being used.
type Problem struct {
	Code    string `json:"code"`
	Option  int    `json:"option,omitempty"`  // 1 is the first, like Question.Correct
	Setting string `json:"setting,omitempty"` // the key
	Level   int    `json:"level,omitempty"`   // of confidence, 1 being the first
	Field   string `json:"field,omitempty"`   // of that level
	Other   string `json:"other,omitempty"`   // the key of the setting that it does not go together with
	// Unfinished means that something is still missing. Anything else is a value
	// that is never right.
	Unfinished bool `json:"-"`
	// onlySaving means that a host can no longer save this, but what is already stored can still be played.
	onlySaving bool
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

// Longest is the most characters that the texts of a question may have. It protects the server.
var Longest = struct{ Text, Option, Explanation int }{Text: 2000, Option: 300, Explanation: 2000}

// TooLong lists the texts that are over the limit. Like Problems, it stays short.
func (q Question) TooLong() []Problem {
	var list []Problem
	length := func(code, text string, limit, option int) {
		if utf8.RuneCountInString(text) > limit {
			list = append(list, Problem{Code: code, Option: option, detail: code})
		}
	}
	length("text_too_long", q.Text, Longest.Text, 0)
	for i, o := range q.Options[:min(len(q.Options), Types[q.Type].Max)] {
		length("option_too_long", o, Longest.Option, i+1)
	}
	length("explanation_too_long", q.Explanation, Longest.Explanation, 0)
	return list
}

// Clean drops the one character that Postgres cannot store. Spaces and line breaks stay, because they matter in code.
func (q *Question) Clean() {
	clean := func(text *string) { *text = strings.ReplaceAll(*text, "\x00", "") }
	if q.Options == nil {
		q.Options = []string{} // not null
	}
	clean(&q.Text)
	clean(&q.Explanation)
	clean(&q.Image)
	for i := range q.Options {
		clean(&q.Options[i])
	}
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
