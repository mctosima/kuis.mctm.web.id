# Build phases

The detailed work items are in the [backlog](BACKLOG.md).

| Phase | Result | Where |
|---|---|---|
| 1. Prototype | One sample quiz: join, answer, confidence, discussion, revote, result; rules read from the settings file | Mac, tested from phones on the same Wi-Fi |
| 2. Quizzes and accounts | Login, host requests, editor, settings screen, presets, paste from AI, images | Mac |
| 3. Bluffs | Complete bluff questions | Mac |
| 4. Reports | Misconception map, exports, follow-up quiz, profile | Mac |
| 5. Release | VM, Tunnel, R2, public address, backups | Production, **only after Martin approves** |

**Phase 1 status (2026-12-22):** built. Not included yet:

- Games live in memory, so restarting the server ends them. Database storage and the pause after a restart come in phase 2.
- Instead of login, only the computer that runs the server can open the teacher page.
- Settings can be changed only in `server/sample-quiz.json`. These keys are not in `defaults.json` yet: `bluff.*`, `filter.*`,
  `report.*`, `sound.enabled`, `join.identity`, `join.student_id*`, `join.login`, `join.email_domains`, `guest_data_days`.

- Every phase ends with a version Martin can try.
- Game rules and scoring have automated tests. Do not run load tests; Martin asked to skip them.

**Needs Martin:** adding the Kuis address to the existing Google login (phase 2) and release approval (phase 5).

**Not in version 1:** team mode, public quiz catalog, spaced review in the profile, open-ended questions, English UI,
phone as a remote, homework with a deadline, polls, multiple correct answers. See the
[candidate list](research/2026-12-22-kahoot-wayground.md#candidates-for-later).
