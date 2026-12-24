# Quizzes and questions

**Question types in version 1:** `multiple_choice` (2–6 options, one correct), `true_false`, and `bluff`.

**Question content:** text, one image, math, code snippet, time limit, and an explanation shown after the answer.

## Math and code

Planned (K-020), for question text, options, and explanations:

- Math is LaTeX between dollar signs: `$x^2$` inside a sentence, `$$…$$` on its own line. `\$` is a normal dollar sign.
- Code uses Markdown backticks, with a language name on a code block for syntax colors.
- Everything else stays plain text. Broken LaTeX shows its source and a warning in the editor instead of breaking the question.
- In pasted JSON, every LaTeX backslash must be doubled (`\\frac`). The AI prompt says so, and the import marks questions where it went wrong.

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
for a single question, such as time limit, points, and whether confidence is asked.

## Sharing

Quizzes are private: each host sees only their own, plus the server's sample quiz, which everyone can open or duplicate but not change.
Deleting a quiz keeps the games that were played with it. A share link (planned, K-024) lets another host copy the quiz. There is no public catalog yet.
