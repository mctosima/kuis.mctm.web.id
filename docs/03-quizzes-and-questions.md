# Quizzes and questions

**Question types in version 1:** `multiple_choice` (2–6 options, one correct), `true_false`, and `bluff`.

**Question content:** text, one image, math, code snippet, time limit, and an explanation shown after the answer.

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

## Quiz settings

All settings, ranges, defaults, and presets are in [09-configuration.md](09-configuration.md). Some can also be overridden
for a single question, such as time limit, points, and whether confidence is asked.

## Sharing

Quizzes are private. A share link lets another host copy the quiz. There is no public catalog yet.
