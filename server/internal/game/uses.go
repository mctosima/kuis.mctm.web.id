package game

import "regexp"

// The front end decides what is math or code: web/src/rich/parse.ts. These are only
// quick checks that never miss it. A few texts too many cost one download.
var (
	mathMarks = regexp.MustCompile(`(?s)\$(\S.*)?\S\$(\D|$)|\$\$.*\S.*\$\$`)
	// Only a code block with a language gets colors, so only that needs a download.
	codeMarks = regexp.MustCompile("(?s)```[^`\\n]*[^`\\s][^`\\n]*\\n.*```")
)

// usesOf tells what the texts of a quiz need, never which question or option needs it.
func usesOf(items []*item) []string {
	has := func(what *regexp.Regexp) bool {
		for _, it := range items {
			if what.MatchString(it.q.Text) || what.MatchString(it.q.Explanation) {
				return true
			}
			for _, option := range it.q.Options {
				if what.MatchString(option) {
					return true
				}
			}
		}
		return false
	}
	var uses []string
	if has(mathMarks) {
		uses = append(uses, "math")
	}
	if has(codeMarks) {
		uses = append(uses, "code")
	}
	return uses
}
