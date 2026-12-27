# Quizzes and questions

**Question types in version 1:** `multiple_choice` (2–6 options, one correct), `true_false`, and `bluff`.

**Question content:** text, one image, math, code snippet, time limit, and an explanation shown after the answer.

## Images

A question can have one image, next to its text and never instead of it. The teacher adds it in the [question editor](02-screens.md#question-editor), where the browser makes it small: a photo of any usual size works.
The server keeps JPEG and PNG: [how it works](06-technical.md#images). During the game it shows on [phones](02-screens.md#player-phone) and on the [projector](02-screens.md#laptop-and-projector), later in the recap and in the [report](04-reports.md#the-report). The image goes along in a copy of the quiz, but it is not part of [paste from AI](#paste-from-ai).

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
- In pasted JSON, every LaTeX backslash must be doubled (`\\frac`). The AI prompt says so, and the import marks questions where it went wrong: [paste from AI](#paste-from-ai).

## Paste from AI

"Tempel dari AI" in the question editor provides a prompt that asks any AI to answer in this fixed format:

```json
{"questions": [{
  "type": "multiple_choice",
  "text": "Berapa kompleksitas waktu rata-rata quicksort?",
  "options": ["O(n^2)", "O(n log n)", "O(log n)", "O(n)"],
  "correct": 2,
  "explanation": "Pembagian rata-rata seimbang, jadi ada log n tingkat."
}, {
  "type": "true_false",
  "text": "Quicksort selalu lebih cepat daripada merge sort.",
  "options": ["Benar", "Salah"],
  "correct": 2,
  "explanation": "Pada kasus terburuk, quicksort butuh O(n^2)."
}]}
```

- `correct` is 1-based. In `true_false`, 1 is "Benar" and 2 is "Salah". `bluff` joins the format when the editor can write it (K-030).
- The prompt itself is in Indonesian and asks for questions in Indonesian unless the teacher chooses otherwise. It names the types and [limits](09-configuration.md#not-host-settings) that the
  server sent to the editor. The teacher can add what the questions are about; otherwise the prompt tells the AI to ask.
- The teacher always reviews the questions before saving, because AI output can be wrong. Nothing reaches the quiz before "Tambahkan … soal".

What is accepted (`web/src/host/editor/paste.ts`):

- Text around the JSON, a Markdown code block, a list without `{"questions": …}`, single questions, and an answer in several parts.
- Small mistakes: a comma too many, a quote inside a text without a backslash, round quotes, a missing type or missing options of `true_false`, and a correct answer given as a letter or
  as the text of an option, when it can mean only one. A number may start with a zero, such as `02`.
- **The letters B and S in `true_false`:** S is "Salah". B can be "Benar" or option B, which is "Salah", so the teacher marks the correct answer.
- **The examples of the prompt are left out,** when the prompt or a whole chat was pasted, and the page says so. Only questions that are exactly the same count as examples.
- **An answer that was cut off** keeps its complete questions, and the page says that the rest is missing. A question that cannot be read, also one without its end, does not cost the
  others; the page says which one it was. The pasted text stays until its questions are added.
- **A next answer** comes behind the questions that are there, and nothing that is there goes away or loses a change. A question that is there already is not repeated.
- **A new version of a question** takes the place of the old one, for example after the AI was asked to count from 1. It is a new version when the type and the question text are the same and, for
  multiple choice, at least half of the options too. Spaces and lost backslashes do not count, and the question is compared as it was read, not as the teacher changed it. A question that the
  teacher changed stays, and the page says so. One that was left out stays left out. Questions within one answer are never merged.
- So a question that the AI reworded comes in as an extra question, and the teacher leaves the old one out. One that was already added to the quiz is not recognized, so it can be added again.
- Unknown fields are ignored, also `settings`. Everything is text, never HTML. A text that is far too long for one quiz is refused, and questions after the most that a quiz can have are left out.

What is marked (`web/src/host/editor/review.ts`):

- **A question that is not finished or not allowed** gives its reasons and can be changed on the spot. It is not added before it is right, not even as a draft.
- **A question with quotes that were not escaped.** Where its texts end is then a guess: an option can be split in two, which shifts the correct one. It is not added before the teacher
  chooses "Sudah cocok" or changes it. A quoted comma, as in `s.split(",")`, looks like valid JSON, so that question is marked when a bracket is closed in the next option, when a space or
  comma stands at the split, or when the spaces between the options differ. That can be a false alarm, and a split without any of these signs is not seen.
- **A formula that lost its backslash.** `\s` in `\sin` does not exist in JSON, so it stays a backslash. But `\f`, `\b`, `\t`, `\n`, and `\r` do, so `\frac` becomes an invisible character and
  "rac". The page names those commands and offers "Perbaiki rumusnya" or "Biarkan apa adanya"; until then the question is not added. A tab counts only in front of the
  rest of a known command (`latex.ts`), and a line break only when that also makes it part of a formula. Code is never touched, so a backslash that was lost there is not seen. Nothing is changed without that button.
- **A correct answer of 0** may mean that the AI counted from 0 everywhere, so the page asks to check all of them. Every question of that answer is marked for it, and the notice
  stays while a marked one is wanted. A new version with another correct answer, or another one chosen by the teacher, takes its mark away. A question that comes back with the same number keeps it.
- Broken LaTeX is a warning, as in the editor.

## Drafts and limits

- **An unfinished question can be saved** as a draft: a missing text, an empty option, too few options, or no correct answer yet. A game cannot be
  opened from a quiz until all its questions are finished.
- **A value that is never right is refused,** and then nothing of that save is stored: an unknown type, too many options, a wrong setting, an image that is not the
  teacher's own, or a text that is too long. The [limits](09-configuration.md#not-host-settings) protect the server.
- Each problem names its question, so the editor can show it there.

## Quiz settings

All settings, ranges, defaults, and presets are in [09-configuration.md](09-configuration.md). Some can also be overridden
for a single question, such as time limit, points, and whether confidence is asked. A new quiz starts with the Khuizzz defaults, or with the
[preset](09-configuration.md#presets) that the host marked for new quizzes.

## Sharing

Quizzes are private: each host sees only their own, plus the server's sample quiz, which everyone can open or duplicate but not change.
Deleting a quiz keeps the games that were played with it. A share link (planned, K-024) lets another host copy the quiz. There is no public catalog yet.
