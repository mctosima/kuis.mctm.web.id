# Mockup of the question editor (K-075), temporary

Martin chose this look on 2026-12-25. It is the model for the real screen and the source to copy from. **Delete this folder before the PR.**

- Look: `laptop.png`, `phone.png`. All states: in `web/`, run `npx vite --config mockup/vite.config.mjs`, and use the "Contoh keadaan" list.
- Unit tests: `node --test mockup/src/*.test.ts`.
- Browser test, 45 checks: `npx vite build --config mockup/vite.config.mjs`, serve `mockup/dist` on port 4180, `mkdir -p mockup/shots`, then
  `node mockup/coba.mjs`. `kontras.mjs` measures contrast the same way, but did not finish within 90 seconds.

## How it works

- Laptop and tablet: list on the left, one open question. Phone: two screens, and the back button returns to the list. No new packages, fonts, or images.
- Reorder with "Naik" and "Turun" or by dragging. Deleting has "Kembalikan". Deleting the correct option sets `correct` to 0.
- Automatic saving (`src/autosave.ts`): 2 seconds after typing stops or when a field is left, one save at a time, at least 5 seconds between saves, at the
  latest after 15 seconds of typing, retries after 5 to 60 seconds. It stops after 409, a login expiry, or text that is too long.
- The phone preview slot belongs to K-076 and stays off.

## Building the real screen

- Suggested files: `web/src/host/editor/` with `Editor.tsx`, `QuestionList.tsx`, `QuestionForm.tsx`, `questions.ts`, `autosave.ts`; all text in `strings.ts`.
- `web/src/api.ts` needs `PUT`, the `issues` of an error, and the new error codes.
- `GET /api/quizzes` needs the number of unfinished questions, and `GET /api/quizzes/{id}` the `issues`, for "Kuis saya" and the start page. Do not use
  `/questions` there, because it sends the correct answers.
- Opening a game from a draft now shows "Berkas kuis belum bisa dibaca." It must say what is missing.
- "Simpan sebagai kuis baru": create a quiz, read its revision, save the questions. Handle `quiz_limit`, the title length, and a retry after half of it worked.
- Not designed yet: `quiz_too_large`, `quiz_not_found`, `setting_invalid`, `type_unknown`.
- The editor must not use the `projector` class on phones, which makes buttons smaller than 44 px.
- `createHint` and `noQuestionsBody` in `strings.ts` say that writing questions is not possible yet.
