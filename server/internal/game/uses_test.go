package game

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"kuis/internal/settings"
)

func usesOfText(text string) []string {
	return usesOf([]*item{{q: settings.Question{Text: text}}})
}

func richCases(t *testing.T) (cases []richCase) {
	raw, err := os.ReadFile("../../../web/src/rich/cases.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &cases); err != nil || len(cases) < 20 {
		t.Fatal(len(cases), err)
	}
	return cases
}

// The front end tests its parser with the same cases.
func TestUsesNeverMissesMathOrCode(t *testing.T) {
	for _, c := range richCases(t) {
		uses := usesOfText(c.Text)
		if len(c.Math) > 0 && !slices.Contains(uses, "math") {
			t.Errorf("%q: math is missed", c.Text)
		}
		if slices.ContainsFunc(c.Blocks, func(lang string) bool { return lang != "" }) && !slices.Contains(uses, "code") {
			t.Errorf("%q: code is missed", c.Text)
		}
	}
	// Money and a word of code are common, and must not make a whole class download something.
	for _, text := range []string{"", "Satu", "Harga $5 dan $10", "$5", "$5-$10", "Harganya $5.", "`x = 1`", "```\nx\n```", "$$"} {
		if uses := usesOfText(text); uses != nil {
			t.Errorf("%q: %v", text, uses)
		}
	}
}

func TestUsesIsKnownInTheLobby(t *testing.T) {
	quiz := func(text, option, explanation string) Quiz {
		q, err := ParseQuiz(fmt.Appendf(nil, `{"title":"Uji","settings":{},"questions":[{"type":"multiple_choice","text":%q,"options":["a",%q],"correct":2,"explanation":%q}]}`, text, option, explanation))
		if err != nil {
			t.Fatal(err)
		}
		return q
	}
	for _, c := range []struct {
		quiz Quiz
		want []string
	}{
		{quiz("Satu", "b", ""), nil},
		{quiz("Satu", "$x$", ""), []string{"math"}},
		{quiz("Satu", "b", "```go\nx\n```"), []string{"code"}},
		{quiz("$$x$$", "b", "```go\nx\n```"), []string{"math", "code"}},
	} {
		g, err := newGame(c.quiz, 0, "1", "t", time.Unix(1000, 0))
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(g.playerState(&player{name: "Ani"}, time.Unix(1000, 0)))
		if s := g.hostState(time.Unix(1000, 0)); !slices.Equal(s.Uses, c.want) || g.phase != lobby {
			t.Errorf("got %v, want %v", s.Uses, c.want)
		}
		// Nothing more than that: not which question, and none of its text.
		if text := string(raw); strings.Contains(text, "Satu") || strings.Contains(text, "$x$") || (c.want == nil) == strings.Contains(text, `"uses"`) {
			t.Error(text)
		}
	}
}

func TestUsesIsKnownAfterARestart(t *testing.T) {
	rec := &fakeRecorder{}
	tb := playWith(t, rec, `{}`, "Ani")
	rec.game.Items[1].Question.Explanation = "Luas $x$"
	tb.restart()
	if uses := tb.conns["Ani"].last.Uses; !slices.Equal(uses, []string{"math"}) {
		t.Error(uses)
	}
}
