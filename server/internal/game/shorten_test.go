package game

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"kuis/internal/settings"
)

func TestShorten(t *testing.T) {
	x := strings.Repeat("x", 50)
	family, flag, accent := "👨‍👩‍👧", "🇮🇩", "e\u0301"
	for name, c := range map[string]struct{ text, want string }{
		"short":                    {"Apa itu  quicksort?\n", "Apa itu  quicksort?\n"},
		"exactly the limit":        {"satu dua tiga empat.", "satu dua tiga empat."},
		"only spaces too long":     {"  satu dua tiga empat.  ", "satu dua tiga empat."},
		"between words":            {"satu dua tiga empat lima", "satu dua tiga empat…"},
		"word ends at the limit":   {"satu dua tiga empat5 lima", "satu dua tiga…"},
		"one long word":            {x, x[:19] + "…"},
		"long word after a short":  {"satu " + x, "satu " + x[:14] + "…"},
		"multi-byte":               {strings.Repeat("語", 50), strings.Repeat("語", 19) + "…"},
		"family emoji":             {x[:17] + family + x, x[:17] + "…"},
		"skin color":               {x[:18] + "👍🏽" + x, x[:18] + "…"},
		"flags":                    {"x" + strings.Repeat(flag, 20), "x" + strings.Repeat(flag, 9) + "…"},
		"flags, cut in the middle": {strings.Repeat(flag, 20), strings.Repeat(flag, 9) + "…"},
		"combining mark":           {x[:18] + accent + x, x[:18] + "…"},
		"only combining marks":     {"e" + strings.Repeat("\u0301", 50), "e" + strings.Repeat("\u0301", 18) + "…"},

		"math that fits":             {"Nilai $a + b$ adalah berapa?", "Nilai $a + b$…"},
		"inside math":                {"Hitung nilai $a + b + c$ ya", "Hitung nilai…"},
		"inside math on a line":      {"Hitung nilai\n$$a + $ + b$$ ya", "Hitung nilai…"},
		"escaped dollar inside math": {`Hitung $a + \$ + b + c$ ya`, `Hitung $a + \$ + b…`},
		"inside code":                {"Apa hasilnya `a $ b c d` ini?", "Apa hasilnya…"},
		"inside a code block":        {"Hasil?\n```go\na := `x`\nb := 2\n```", "Hasil?\n```go\na…\n```"},
		"math after a long word":     {x[:15] + "($a + b$)", x[:15] + "(…"},
		"all math":                   {"$$a + b + c + d + e + f + g$$", "a + b + c + d + e +…"},
		"all math, just too long":    {"$a + b + c + d + ef$", "$a + b + c + d + ef$"},
		"all code":                   {"```\nfor i := 0; i < n; i++ {}\n```", "```\nfor i := 0;…\n```"},
		"all math, only the marks":   {"$$a + b + c + d + e$$", "a + b + c + d + e…"},

		"intro and a code block":  {"Apa?\n```python\nfor i in range(3): print(i)\n```\nBerapa?", "Apa?…"},
		"intro and a formula":     {"Cari $$a + b + c + d + e$$ lalu pilih", "Cari a + b + c + d…"},
		"intro of half the room":  {"Hitung ini $a + b + c + d$ ya", "Hitung ini…"},
		"code with dollars":       {"`echo $PATH dan $HOME sekarang`", "`echo $PATH dan…`"},
		"code with math":          {"```\na $b + c + d + e + f$ g\n```", "```\na $b + c +…\n```"},
		"code block on one line":  {"```echo satu dua tiga empat```", "```echo satu dua…```"},
		"code after an intro":     {"Apa? `$a=$b; echo $a, $b;` ya", "Apa? `$a=$b; echo…`"},
		"backticks in code":       {"``satu dua tig ` empat lima``", "``satu dua tig…``"},
		"dollar before code":      {"$x? `f(&$x); echo $y; echo $z;`", "$x? `f(&$x); echo…`"},
		"code with a backtick":    {"`` `date` satu dua tiga ``", "`` `date` satu…``"},
		"code block, only a name": {"```" + x + "\n```", "```" + x[:13] + "…```"},

		"code block with a long end": {"```\n$a=$b + $c + $d + $e\n````", "```\n$a=$b + $c…\n```"},
		"code behind the mark":       {"```a = $b;\n$c=$d + $e;\n```", "```\na = $b;…\n```"},
		"math in the text of math":   {`$$\text{a $x$ b} + c + d$$`, `\text{a x b} + c +…`},
		"price before a formula":     {"$5 untuk satu ($x + 1$) ya", "$5 untuk satu…"},
		"prices before a formula":    {"(5$) atau 6 ($x + 1$)", "(5$) atau 6…"},
		"price cut from its number":  {"Beli $5/10/200/10/$10/5", "Beli…"},

		"one dollar sign":           {"Harga $5 untuk satu buku tulis", "Harga $5 untuk satu…"},
		"two prices":                {"Harga $5 untuk satu, $10 untuk dua", "Harga $5 untuk…"},
		"price before math":         {"Harga $5 dan $x + y + z + w$ berapa", "Harga $5 dan…"},
		"price far before a dollar": {"Biaya $5 satu dua tiga empat US$?", "Biaya $5 satu dua…"},
		"prices without a space":    {"Beli $5/$10 untuk satu, dua", "Beli $5/$10 untuk…"},
		"space after the opening":   {"Harga $ 5 dan 6$ satu dua", "Harga $ 5 dan 6$…"},
		"space inside $$":           {"Hitung nilai $$ a + b $$ ya", "Hitung nilai…"},
		"dollar sign at the edge":   {"Berapa harganya US$ kalau begitu", "Berapa harganya US$…"},
		"one backtick":              {"Tanda ` dipakai untuk apa saja", "Tanda ` dipakai…"},
		"escaped dollars":           {`Dari \$5 sampai \$10 sampai \$20`, `Dari \$5 sampai…`},
		"escaped dollar, cut":       {x[:18] + `\$5`, x[:18] + "…"},
	} {
		got := shorten(c.text, 20)
		if got != c.want {
			t.Errorf("%s: %q, want %q", name, got, c.want)
		}
		if n := utf8.RuneCountInString(got); n > 20 {
			t.Errorf("%s: %d characters", name, n)
		}
	}
}

type richCase struct {
	Text string
	Math []struct {
		Tex     string
		Display bool
	}
	Blocks []string
}

// spans lists the formulas and the code in text as span reads them.
func spans(text string) (math, code []string) {
	runes := []rune(text)
	for i := 0; i < len(runes); {
		length, mark := span(runes, i)
		if part := string(runes[i : i+length]); mark > 0 && part[0] == '$' {
			math = append(math, part)
		} else if mark > 0 {
			code = append(code, part)
		}
		i += length
	}
	return math, code
}

// The front end tests its parser with the same cases. Any difference can cut through a formula.
func TestSpanReadsTextsAsTheFrontEnd(t *testing.T) {
	for _, c := range richCases(t) {
		var want []string
		for _, m := range c.Math {
			mark := "$"
			if m.Display {
				mark = "$$"
			}
			want = append(want, mark+m.Tex+mark)
		}
		math, code := spans(c.Text)
		for i := range math {
			mark := math[i][:min(run([]rune(math[i]), '$'), 2)]
			math[i] = mark + strings.TrimSpace(strings.Trim(math[i], "$")) + mark
			if i < len(want) && strings.HasSuffix(want[i], `\$$`) {
				math[i] = want[i] // Trim also removed the escaped one
			}
		}
		if !slices.Equal(math, want) {
			t.Errorf("%q: math %q, want %q", c.Text, math, want)
		}
		blocks := slices.DeleteFunc(code, func(s string) bool { _, _, n := fenceAt([]rune(s), 0); return n == 0 })
		if len(blocks) != len(c.Blocks) {
			t.Errorf("%q: blocks %q, want %q", c.Text, blocks, c.Blocks)
		}
	}
}

// Wherever a text is cut, every formula in the result is whole, and was a formula before.
func TestShortenNeverMakesOrCutsMath(t *testing.T) {
	cases := richCases(t)
	for i, c := range cases {
		text := "Kata " + c.Text + " dan " + cases[(i+37)%len(cases)].Text + " selesai"
		full, _ := spans(text)
		for limit := 5; limit < utf8.RuneCountInString(text); limit++ {
			got := shorten(text, limit)
			if math, _ := spans(got); len(math) > len(full) || !slices.Equal(math, full[:len(math)]) {
				t.Errorf("%q at %d: %q has %q", text, limit, got, math)
			}
		}
	}
}

// Backticks in a formula that open no code are read as one mark, here as on the phones.
func TestShortenBackticksInMath(t *testing.T) {
	text := "$x``$ " + strings.Repeat("kata ", 300) + "`"
	if got, want := shorten(text, 300), "$x``$ "+strings.TrimSpace(strings.Repeat("kata ", 58))+"…"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}

	for text, limit := range map[string]int{
		"$K````$−\nmodulé\nlog:```-$”}`":            14,
		"$```$”kata `-55$$":                         10,
		"$modulé``$$\n````kata K`log:````moduléx-−": 26,
	} {
		full, _ := spans(text)
		got := shorten(text, limit)
		if math, _ := spans(got); len(math) > len(full) || !slices.Equal(math, full[:len(math)]) {
			t.Errorf("%q has the formulas %q, but the full text %q", got, math, full)
		}
	}
}

// A long row of backticks once took quadratic time, while every game waited. Here that
// takes many seconds, and reading the row once takes milliseconds.
func TestShortenReadsBackticksOnce(t *testing.T) {
	const n = 50_000
	text := "$$$" + strings.Repeat("`", n) + strings.Repeat(" ", n) + "a"
	start := time.Now()
	shorten(text, 300)
	if d := time.Since(start); d > 2*time.Second {
		t.Errorf("took %v", d)
	}
}

// Whatever a teacher types, the result is bounded, valid, and not empty.
func FuzzShorten(f *testing.F) {
	for _, s := range []string{"$$a$ `b` \\$ 👨‍👩‍👧 🇮🇩 e\u0301", "```\n$x$```", "$1 $ $$ `` ` \\", "\\\\$ $$$$$ \n\t"} {
		f.Add(s, 5)
		f.Add("Apa? "+s, 12)
		f.Add(strings.Repeat(s, 40), 20)
	}
	f.Fuzz(func(t *testing.T, s string, limit int) {
		if limit < 1 || limit > 1000 || !utf8.ValidString(s) {
			return
		}
		got := shorten(s, limit)
		if n := utf8.RuneCountInString(got); n > limit || !utf8.ValidString(got) || got == "" && strings.TrimSpace(s) != "" {
			t.Fatalf("%q at %d: %q", s, limit, got)
		}
	})
}

// longGame is a quiz at the limits of the editor, played by one player who is always wrong.
func longGame(char string, texts ...string) (*Game, *player) {
	options := []string{strings.Repeat(char, 299) + "1", strings.Repeat(char, 299) + "2"}
	rules, err := settings.Resolve()
	if err != nil {
		panic(err)
	}
	p := &player{id: "p", name: "Ani"}
	g := &Game{rules: rules, players: []*player{p}, phase: finished}
	for _, text := range texts {
		q := settings.Question{Type: "multiple_choice", Text: text, Options: options, Correct: 2}
		g.items = append(g.items, &item{q: q, rules: rules, revealed: true, order: []int{0, 1},
			rounds: []*round{{answers: map[*player]*answer{p: {option: 0, level: 2, locked: true}}}}})
	}
	return g, p
}

func TestRecapIsBounded(t *testing.T) {
	// JSON writes "<" as six bytes, which is the most for one character.
	for char, limit := range map[string]int{"x": 110_000, "é": 200_000, "語": 300_000, "😀": 400_000, "<": 560_000} {
		full := strings.Repeat(char, 2000)
		for name, texts := range map[string][]string{
			"at the budget":       slices.Concat(slices.Repeat([]string{full}, 14), slices.Repeat([]string{full[:len(char)*20]}, 85), []string{full[:len(char)*300]}),
			"just over":           slices.Concat(slices.Repeat([]string{full}, 14), slices.Repeat([]string{full[:len(char)*20]}, 85), []string{full[:len(char)*301]}),
			"far over the budget": slices.Repeat([]string{full}, 100),
		} {
			g, p := longGame(char, texts...)
			s := g.playerState(p, g.deadline)
			raw, err := json.Marshal(s)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%s, %s: %d bytes", char, name, len(raw))
			if len(s.Me.Recap) != 100 || len(raw) > limit {
				t.Errorf("%s, %s: %d entries in %d bytes, want at most %d", char, name, len(s.Me.Recap), len(raw), limit)
			}
		}
	}
}

func TestRecapBudget(t *testing.T) {
	long, exact := strings.Repeat("é", 2000), strings.Repeat("é", 300)
	texts := slices.Repeat([]string{long}, 15) // exactly the budget
	g, p := longGame("x", texts...)
	g.items = append(g.items, &item{q: settings.Question{Text: "Pemanasan"}, warmup: true}) // does not count
	for i, e := range g.recap(p) {
		if e.Text != long {
			t.Errorf("at the budget, question %d has %d characters", i+1, utf8.RuneCountInString(e.Text))
		}
	}
	g, p = longGame("x", append(texts, exact, "Apa?")...)
	g.items[1].revealed = false // still counts: the budget is for the whole quiz
	recap := g.recap(p)
	if n := utf8.RuneCountInString(recap[0].Text); n != 300 {
		t.Errorf("over the budget, a long question has %d characters", n)
	}
	if recap[14].Text != exact || recap[15].Text != "Apa?" {
		t.Error("over the budget, a question of up to 300 characters is not complete")
	}
}

func TestOnlyTheRecapIsShortened(t *testing.T) {
	tb := play(t, `{`+noWarmup+`,"reveal.correct_answer":"at_end"}`, "Ani")
	long := strings.TrimSpace(strings.Repeat("kata ", 400))
	g := tb.hub.games[tb.code]
	g.items[0].q.Text = long
	g.items[1].q.Text = strings.Repeat("x", recapBudget)
	tb.press("start")
	if tb.conns["Ani"].last.Question.Text != long || tb.host.last.Question.Text != long {
		t.Error("the live question is not complete")
	}
	tb.press("close", "reveal", "next", "close", "reveal", "next")
	tb.phase(finished)
	recap, key := tb.conns["Ani"].last.Me.Recap, tb.host.last.Host.Key
	if want := strings.TrimSpace(strings.Repeat("kata ", 60)) + "…"; recap[0].Text != want || len(recap) != 2 {
		t.Errorf("recap: %q in %d entries", recap[0].Text, len(recap))
	}
	if key[0].Text != long {
		t.Error("the teacher's key is not complete")
	}
}
