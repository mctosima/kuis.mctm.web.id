package game

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// These limits, in characters, protect the server, so they are not host settings. The
// recap of a quiz with 100 long questions would not reach a phone in time.
const (
	recapBudget  = 30_000 // up to this many for all questions together, every text is complete
	maxRecapText = 300    // above the budget, the length of each question
	maxLanguage  = 20     // of the name behind the opening mark of a code block
)

// fillRecapTexts decides how much of each question the recap on phones shows.
func (g *Game) fillRecapTexts() {
	total := 0
	for _, it := range g.items {
		if !it.warmup {
			total += utf8.RuneCountInString(it.q.Text)
		}
	}
	for _, it := range g.items {
		it.recapText = it.q.Text
		if total > recapBudget {
			it.recapText = shorten(it.q.Text, maxRecapText)
		}
	}
}

// shorten returns text unchanged when it has at most limit characters. Otherwise it
// returns the start of it, at most limit characters including the final "…". It
// prefers to cut between words, and never cuts inside a visible character that is made
// of several runes. It cuts before math or code, unless that would leave less than half
// of the room in use: then the start of its source follows, as code or as plain text.
func shorten(text string, limit int) string {
	if utf8.RuneCountInString(text) <= limit {
		return text
	}
	runes := []rune(strings.TrimSpace(text))
	if len(runes) <= limit {
		return string(runes)
	}
	room := limit - 1
	cut, start, mark := cutAt(runes, room, span)
	if mark > 0 && 2*cut < room {
		length, _ := span(runes[start:])
		before, inside, after := source(runes[start:start+length], mark)
		if left := room - start - len(before) - len(after); left > 0 {
			cut, _, _ = cutAt(inside, left, plain)
			// Part of a row of backticks could close the code too early.
			part := strings.TrimRight(string(inside[:cut]), "` \t\r\n")
			return string(runes[:start]) + string(before) + part + "…" + string(after)
		}
	}
	return strings.TrimSpace(string(runes[:cut])) + "…"
}

// cutAt returns the best place to cut text to at most room runes. When math or code is
// in the way, it also returns where that starts and the length of its mark.
func cutAt(text []rune, room int, span func([]rune) (length, mark int)) (cut, start, mark int) {
	if len(text) <= room {
		return len(text), 0, 0
	}
	word, last := 0, 0 // the last places to cut: between words, and between characters
	for i := 0; i <= room; {
		if i > 0 && !joined(text, i) {
			last = i
			if unicode.IsSpace(text[i]) {
				word = i
			}
		}
		start = i
		var length int
		length, mark = span(text[i:])
		i += length
	}
	switch {
	case word > last/2: // otherwise one very long word would remove most of the text
		cut = word
	case last > 0 || mark > 0:
		cut = last
	default:
		cut = room // one character with hundreds of combining marks
	}
	return cut, start, mark
}

// source splits math or code into what may be cut, and what must stay around it. Code
// keeps its marks, so that a dollar sign in it never looks like math. Math loses them,
// because half a formula cannot be shown. Only a single $ stays, without its partner: it
// may be a price after all.
func source(text []rune, mark int) (before, inside, after []rune) {
	inside = text[mark : len(text)-mark]
	if text[0] == '$' {
		if mark == 1 {
			before = text[:mark]
		}
		return before, []rune(strings.TrimSpace(string(inside))), nil
	}
	before, after = text[:mark], text[len(text)-mark:]
	if mark >= 3 { // a block keeps its lines, with the name of its language
		name, code, ok := strings.Cut(string(inside), "\n")
		if ok && len(strings.Fields(name)) <= 1 && utf8.RuneCountInString(name) <= maxLanguage && strings.TrimSpace(code) != "" {
			before = []rune(string(before) + strings.TrimSpace(name) + "\n")
			after = []rune("\n" + string(after))
			return before, []rune(strings.Trim(code, "\r\n")), after
		}
	}
	inside = []rune(strings.TrimSpace(string(inside)))
	if len(inside) > 0 && inside[0] == '`' {
		before = []rune(string(before) + " ") // or it would make the mark longer
	}
	return before, inside, after
}

func plain([]rune) (length, mark int) { return 1, 0 }

// span returns how many runes at the start of text must stay together, and for math and
// code how long the mark on each side is. The format is in
// docs/03-quizzes-and-questions.md#math-and-code. A mark that is never closed is plain text.
// A single $ follows the rules of Pandoc, so that prices stay plain text: no space after
// the opening one, and no space before or digit after the closing one.
func span(text []rune) (length, mark int) {
	switch text[0] {
	case '\\':
		if len(text) > 1 && text[1] == '$' {
			return 2, 0
		}
	case '`':
		mark = run(text, '`')
		for i := mark; i < len(text); {
			n := run(text[i:], '`')
			if n == mark {
				return i + n, mark
			}
			i += max(n, 1)
		}
		return mark, 0
	case '$':
		mark = min(run(text, '$'), 2)
		if mark == 1 && len(text) > 1 && unicode.IsSpace(text[1]) {
			return mark, 0
		}
		for i := mark; i < len(text); i++ {
			if text[i] == '\\' {
				i++ // \$ does not close math
				continue
			}
			if text[i] == '`' {
				if _, code := span(text[i:]); code > 0 {
					break // dollars inside code are code
				}
			}
			if run(text[i:], '$') < mark {
				continue
			}
			if mark == 1 && (unicode.IsSpace(text[i-1]) || i+1 < len(text) && unicode.IsDigit(text[i+1])) {
				break // the opening one was a price, as in "$5 dan $x$" and "$5/$10"
			}
			return i + mark, mark
		}
		return mark, 0
	}
	return 1, 0
}

// run counts how often mark is repeated at the start of text.
func run(text []rune, mark rune) int {
	n := 0
	for n < len(text) && text[n] == mark {
		n++
	}
	return n
}

// joined reports whether the rune at i belongs to the same visible character as the one before it.
func joined(text []rune, i int) bool {
	const joiner = '\u200d' // as in family emoji
	r := text[i]
	if isFlag(r) { // two letters make one flag
		n := 0
		for n < i && isFlag(text[i-1-n]) {
			n++
		}
		return n%2 == 1
	}
	return unicode.Is(unicode.M, r) || r == joiner || text[i-1] == joiner ||
		r >= 0x1F3FB && r <= 0x1F3FF || // skin colors
		r >= 0xE0020 && r <= 0xE007F // flags of regions
}

func isFlag(r rune) bool { return r >= 0x1F1E6 && r <= 0x1F1FF }
