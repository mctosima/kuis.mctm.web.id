# Quizzes and questions

**Question types in version 1:** `multiple_choice` (2–6 options, one correct), `true_false`, and `bluff`.

**Question content:** text, one image, math, code snippet, time limit, and an explanation shown after the answer.

## Math and code

In question text, options, and explanations:

- Math is LaTeX between dollar signs: `$x^2$` inside a sentence, `$$…$$` on its own line. `\$` is a normal dollar sign.
- **Money stays text:** "Harga $5 dan $10" has no math. A formula starts with a dollar sign that has no letter before it and no space after it, and ends with one
  that has no space before it and no digit after it. An amount followed by words is money too, also with a unit or a mark right after it:
  "$5 atau 10$", "$5k atau 10$", "$5/kg atau 10$", "($5) atau (10$)". So is an amount before the dollar sign: "10$, 20$", "(10$)", "10$/kg", "10$-20$",
  "10$=Rp150.000". A dollar sign alone in brackets or quotes, such as "USD ($)", is text too.
  - Still math: an amount followed by a math word such as `sin`, `log`, or `mod` (`$2 sin x$`), and one letter after a slash that is no usual unit
    (`$5/x atau 6/x$`). The units of one letter are m, g, l, s, and h.
- `%` in a formula is a percent sign, with or without a backslash. In LaTeX it would start a comment and hide the rest.
- A formula cannot define its own commands, such as with `\def`, `\let`, or `\newcommand`. It counts as broken, and the editor says why.
- An equation number, from `\tag{1}` or from `align`, stands right behind the formula.
- In the editor's list of questions, a `$$…$$` formula stays on the line with the text.
- Code uses Markdown backticks: one on each side inside a sentence, three on lines of their own for a block, with a language name for syntax colors.
  Dollar signs inside code are code. The language is a known name alone behind the opening backticks. Anything else there, such as `else`, is taken as the
  first line of the code, so nothing is lost. `web/src/rich/languages.ts` has the names: those with colors, and those without, such as `text`, `pseudocode`, and `ruby`.
- Everything else stays plain text, also a mark that is never closed. Broken LaTeX shows its source and a warning in the editor instead of breaking the
  question; the question can still be saved and played.
- When a very long quiz has [shortened questions in the recap](09-configuration.md#not-host-settings), a formula or code that does not fit is left out as a
  whole. Only when that would leave less than half of the allowed length, the start of it is shown: code as shorter code, and a formula as its source,
  never as half a formula.
- There is no setting for this, because it only happens when the teacher types these marks.
- In pasted JSON (planned, K-018), every LaTeX backslash must be doubled (`\\frac`). The AI prompt says so, and the import marks questions where it went wrong.

## Paste from AI

Khuizzz provides a prompt that asks any AI to answer in this fixed format:

```json
{"questions": [{
  "type": "multiple_choice",
  "text": "Berapa kompleksitas waktu rata-rata quicksort?",
  "options": ["O(n^2)", "O(n log n)", "O(log n)", "O(n)"],
  "correct": 2,
  "explanation": "Pembagian rata-rata seimbang, jadi ada log n tingkat."
}]}
```

- `correct` is 1-based.
- The prompt itself is in Indonesian and asks for questions in Indonesian unless the teacher chooses otherwise.
- Accept JSON wrapped in a Markdown code block. Mark invalid questions and let the teacher fix them.
- The teacher always reviews the questions before saving, because AI output can be wrong.

## Drafts and limits

- **An unfinished question can be saved** as a draft: a missing text, an empty option, too few options, or no correct answer yet. A game cannot be
  opened from a quiz until all its questions are finished.
- **A value that is never right is refused,** and then nothing of that save is stored: an unknown type, too many options, a wrong setting, or a text
  that is too long. The [limits](09-configuration.md#not-host-settings) protect the server.
- Each problem names its question, so the editor can show it there.

## Quiz settings

All settings, ranges, defaults, and presets are in [09-configuration.md](09-configuration.md). Some can also be overridden
for a single question, such as time limit, points, and whether confidence is asked. A new quiz starts with the Khuizzz defaults, or with the
[preset](09-configuration.md#presets) that the host marked for new quizzes.

## Sharing

Quizzes are private: each host sees only their own, plus the server's sample quiz, which everyone can open or duplicate but not change.
Deleting a quiz keeps the games that were played with it. A share link (planned, K-024) lets another host copy the quiz. There is no public catalog yet.
