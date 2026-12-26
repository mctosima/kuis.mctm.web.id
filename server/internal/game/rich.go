package game

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// The rules of web/src/rich/parse.ts, which decides what players see as math and code:
// docs/03-quizzes-and-questions.md#math-and-code. Shortening a text needs exactly the
// same ones, or it cuts through a formula. Both sides are tested with cases.json.

const (
	space    = `[\s\v\p{Z}\x{FEFF}]` // as \s in JavaScript
	mathWord = `(?:(?:arc)?(?:sin|cos|tan|sec|csc|cot)h?|log|ln|exp|lim|mod|max|min|gcd|det)`
)

var (
	isMathWord     = regexp.MustCompile(`^` + mathWord + `$`)
	startsWithMath = regexp.MustCompile(`^` + space + `+` + mathWord + `(?:\P{L}|$)`)
	startsWithWord = regexp.MustCompile(`^` + space + `+\p{L}{2,}`)
	normalWord     = regexp.MustCompile(space + `(\p{L}{2,})`)
	bracketWord    = regexp.MustCompile(space + `\((\p{L}{2,})`)
	sentence       = regexp.MustCompile(`^(?:` + space + `+[^\s\v\p{Z}\x{FEFF}\\^_={}+*<>]+){2,}` + space + `*$`)
	amount         = regexp.MustCompile(`^\d[\d.,]*((?:rb|jt|ribu|juta|([kKM]))?(?:/(?:\p{L}{2,}|([mglsh]))[²³]?)*(?:-an)?[)\],;?"'”’]*)` + space)
	openBracket    = regexp.MustCompile(`^\d[^\\]*\($`)
	markAfterMoney = regexp.MustCompile(`^(?:[,.;)\]/"'”’–]|[?!:]` + space + `|[-+=−]` + space + `?\d[\d.,]*(?:\$|[,;]` + space + `)|-an(?:[^\p{L}$]|$))`)
	wordAfterMoney = regexp.MustCompile(`^(?:[-+=−]` + space + `?\d[\d.,]*` + space + `+(\p{L}{2,})|=` + space + `?(\p{L}{2,3})\$?\.?` + space + `?\d)`)
	aloneInside    = []string{"()", "[]", `""`, "“”", "''", "‘’"}
)

// span returns how many runes from at must stay together, and for math and code how
// long the mark at its start is. A mark that is never closed is plain text.
func span(text []rune, at int) (length, mark int) {
	switch text[at] {
	case '\\':
		if at+1 < len(text) && text[at+1] == '$' {
			return 2, 0
		}
	case '`':
		if length, mark = codeAt(text, at); length == 0 {
			return mark, 0
		}
		return length, mark
	case '$':
		if length, mark = mathAt(text, at); length == 0 {
			return mark, 0
		}
		return length, mark
	}
	return 1, 0
}

// codeAt returns length 0 when no code starts at this backtick.
func codeAt(text []rune, at int) (length, mark int) {
	mark = run(text[at:], '`')
	if _, _, length := fenceAt(text, at); length > 0 {
		return length, mark
	}
	for i := at + mark; i < len(text); {
		n := run(text[i:], '`')
		if n == mark {
			if strings.TrimFunc(string(text[at+mark:i]), white) == "" {
				return 0, mark
			}
			return i + n - at, mark
		}
		i += max(n, 1)
	}
	return 0, mark
}

// fenceAt reads a code block: what stands behind the opening mark, the lines up to the
// closing mark, which may be longer, and the length of it all. 0 is no block.
func fenceAt(text []rune, at int) (first, code string, length int) {
	mark := run(text[at:], '`')
	if mark < 3 {
		return "", "", 0
	}
	from := at + mark
	for from < len(text) && text[from] != '\n' {
		if text[from] == '`' {
			return "", "", 0
		}
		from++
	}
	for i := from + 1; i < len(text); i++ {
		if n := run(text[i:], '`'); n >= mark {
			code = string(text[from+1 : i])
			if strings.TrimFunc(code, white) == "" {
				return "", "", 0
			}
			return string(text[at+mark : from]), code, i + n - at
		} else if n > 0 {
			i += n - 1
		}
	}
	return "", "", 0
}

// mathAt returns length 0 when no formula starts at this dollar sign, which is then most often money.
func mathAt(text []rune, at int) (length, mark int) {
	mark = min(run(text[at:], '$'), 2)
	from := at + mark
	if mark == 1 {
		if from == len(text) || white(text[from]) {
			return 0, mark
		}
		if at > 0 {
			before := text[at-1]
			if unicode.IsLetter(before) || digit(before) && afterMoney(string(text[from:min(from+40, len(text))])) {
				return 0, mark
			}
			if slices.Contains(aloneInside, string([]rune{before, text[from]})) && (from+1 == len(text) || text[from+1] != '$') {
				return 0, mark
			}
		}
	}
	for i := from; i < len(text); i++ {
		switch text[i] {
		case '\\':
			i++
		case '`':
			if n, _ := codeAt(text, i); n > 0 {
				return 0, mark // dollars inside code are code
			}
			i += run(text[i:], '`') - 1 // the whole run is text, not a shorter mark in it
		case '\n':
			if mark == 1 && blankLine(text[i+1:]) {
				return 0, mark
			}
		case '$':
			if run(text[i:], '$') < mark {
				continue
			}
			tex := string(text[from:i])
			if strings.TrimFunc(tex, white) == "" ||
				mark == 1 && (white(text[i-1]) || i+1 < len(text) && digit(text[i+1]) || isMoney(tex)) {
				return 0, mark
			}
			return i + mark - at, mark
		}
	}
	return 0, mark
}

// afterMoney reports whether next, behind an amount and its dollar sign, shows that it was a price.
func afterMoney(next string) bool {
	if markAfterMoney.MatchString(next) {
		return true
	}
	m := wordAfterMoney.FindStringSubmatch(next)
	return m != nil && !isMathWord.MatchString(m[1]+m[2])
}

// isMoney reports whether two dollar signs have a sentence about money between them.
func isMoney(tex string) bool {
	if openBracket.MatchString(tex) {
		return true
	}
	m := amount.FindStringSubmatchIndex(tex)
	if m == nil {
		return false
	}
	rest := tex[m[3]:]
	if startsWithMath.MatchString(rest) || m[2] < m[3] && !startsWithWord.MatchString(rest) {
		return false
	}
	for _, at := range []int{m[6], m[4]} { // the letter of the unit, or else of the amount
		if at >= 0 {
			if regexp.MustCompile(`\p{L}` + space + `+` + tex[at:at+1] + `(?:\P{L}|$)`).MatchString(rest) {
				return false // a variable
			}
			break
		}
	}
	normal := func(words *regexp.Regexp) bool {
		return slices.ContainsFunc(words.FindAllStringSubmatch(rest, -1), func(m []string) bool { return !isMathWord.MatchString(m[1]) })
	}
	return sentence.MatchString(rest) &&
		(normal(normalWord) || strings.Count(rest, "(") > strings.Count(rest, ")") && normal(bracketWord))
}

// blankLine reports whether nothing stands before the next line break.
func blankLine(text []rune) bool {
	i := slices.IndexFunc(text, func(r rune) bool { return r != ' ' && r != '\t' })
	return i >= 0 && text[i] == '\n'
}

func digit(r rune) bool { return r >= '0' && r <= '9' }

func white(r rune) bool { return r != 0x85 && unicode.IsSpace(r) || r == 0xFEFF } // as space

// run counts how often mark is repeated at the start of text.
func run(text []rune, mark rune) int {
	n := 0
	for n < len(text) && text[n] == mark {
		n++
	}
	return n
}
