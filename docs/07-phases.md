# Build phases

The detailed work items are in the [backlog](BACKLOG.md).

| Phase | Result | Where |
|---|---|---|
| 1. Prototype | One sample quiz: join, answer, confidence, discussion, revote, result; rules read from the settings file | Mac, tested from phones on the same Wi-Fi |
| 2. Quizzes and accounts | Database and login, then a **first private release** for Martin only, then host requests, editor, settings screen, presets, paste from AI, images, math and code, ID number, betting with a balance | Mac, then production **after Martin approves each release** |
| 3. Bluffs | Complete bluff questions, then optional power-ups | Same |
| 4. Reports | Results per question and per player with a CSV file (built early, K-033), misconception map, follow-up quiz, profile | Same |
| 5. Open to other hosts | Backups with a tested restore, trademark check, license | Production |

**Phase 1 status (2026-12-24):** done. Martin tested it with a real phone and approved it. Not included yet:

- Games live in memory, so restarting the server ends them. Phase 2 saves them in the database and continues them after a restart.
- Without Google login, which came in phase 2, only the computer that runs the server can open the teacher page.
- Settings can be changed only in `server/sample-quiz.json`; a duplicate in "Kuis saya" keeps the ones it was copied with. Questions got an editor in phase 2. These keys are not in `defaults.json` yet: `bluff.*`, `filter.*`,
  `report.difficult_below`, `report.sure_level`, `sound.enabled`, `join.identity`, `wager.*`, `power_ups.*`, `join.login`, `join.email_domains`, `guest_data_days`.

The first release moved from phase 5 to right after login (Martin, 2026-12-24), so the app can be tried from the tablet and real phones.

- Every phase ends with a version Martin can try.
- Game rules and scoring have automated tests. Do not run load tests; Martin asked to skip them.

**Needs Martin:** adding the Khuizzz address to the existing Google login (phase 2) and approval of each release.

**Not in version 1:** team mode, public quiz catalog, spaced review in the profile, open-ended questions, English UI,
phone as a remote, homework with a deadline, polls, multiple correct answers. See the
[candidate list](research/2026-12-22-kahoot-wayground.md#candidates-for-later).
