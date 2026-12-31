# Khuizzz (local folder: mcthoot)

Live classroom quiz with confidence betting, discuss-and-revote, and player-written bluffs.
Read [docs/README.md](docs/README.md) first; it links to every design document.

## Status (2026-12-31)

- **Phase 1, the prototype, is done:** Martin tested and approved it on 2026-12-24. See [docs/07-phases.md](docs/07-phases.md)
  for what it covers and leaves out. **Public** repo: `mctosima/kuis.mctm.web.id`. Live at `kuis.mctm.web.id` since 2026-12-24; only the admin can host. Two R2 buckets exist:
  `kuis-media` (question images, public address) and `kuis-backup` (private, still empty).
- Phase 2, quizzes and accounts, has started: games are saved in the database (K-010) and continue after a restart (K-011), and teachers log in with Google (K-012), tried with real accounts, have their own quizzes (K-014), write questions in the editor with a live phone preview (K-074 to K-076), change the settings of a quiz (K-016), use math and code in questions (K-020), paste questions from an AI (K-018), and add an image to a question (K-019, on at the real site since 2026-12-31). A quiz can ask players for an ID number (K-025), and presets fill in its settings, also for new quizzes (K-017). Finished games have a report per question and per player, with a CSV file (K-033). The first private release (K-040) is done: Martin played it on the tablet and a real phone on 2026-12-25. All planned work is in [docs/BACKLOG.md](docs/BACKLOG.md).

## Code

- `server/`: Go. `internal/settings` (`defaults.json`, also with the built-in presets; `schema.go`: validation, saving, warnings), `internal/game` (state machine, scoring, views, `record.go`: what is saved, `restore.go`: continuing after a restart, `report.go`: the report of a finished game),
  `internal/login` (Google login, sessions), `internal/library` ("Kuis saya", a host's own presets, and what a report needs), `internal/images` (images for questions, in R2), `internal/store` (Postgres queue, accounts, and quizzes; used only when `KUIS_DB_URL` is set), `main.go`, `account.go`, `quizzes.go`, `presets.go`, `reports.go`, `images.go`, `socket.go`, `limits.go` (limits per address).
- `supabase/`: database migrations, applied by the release after Martin's approval.
- `deploy/`, `.github/workflows/release.yml`: automatic releases after Martin's approval, on since 2026-12-24. Test: `deploy/test.sh` (needs Docker).
- `web/`: React. `src/player`, `src/host`, `src/host/editor` (question editor: `autosave.ts` when and what to save, `questions.ts` rules, `copy.ts` "Simpan sebagai kuis baru"; `PasteWindow.tsx` "Tempel dari AI": `paste.ts` reads the answer, `review.ts` what can be added, `latex.ts` commands that JSON damages; `image.ts`, `uploads.ts`, and `ImageField.tsx` the image of a question; `PhonePreview.tsx` made of the parts in `src/player/Question.tsx`; `parts.tsx` and `saving.ts` are shared with the settings), `src/host/settings` (settings screen, built from what the server sends; `Presets.tsx`), `src/host/report` (reports; `csv.ts` the file), `src/host/Access.tsx` and `Admin.tsx` (asking to host, and the Admin page), `src/player/Picture.tsx` (images of questions: trying again, enlarging), `src/rich` (math and code in texts: `parse.ts` the format, `RichText.tsx` shows it), `src/strings.ts` (all UI text), `src/useGame.ts` (connection).
- Run: double-click `start.command`, or `npm run build` in `web/`, then `go run .` in `server/`. Teacher page: `http://localhost:3109/host`.
- Test: `go test ./...` in `server/` (database tests are skipped without `TEST_DB_URL`; GitHub always runs them); `npm test` in `web/`, where `npm run build` also type-checks. In a real browser: `main-kuis.mjs`, `main-editor.mjs`, `main-pengaturan.mjs`, `main-rumus.mjs` (math and code), `main-tempel.mjs` (paste from AI), `main-masuk.mjs` (login), `main-host.mjs` (asking to host and the Admin page), `main-nomor.mjs` (joining with an ID number), `main-gambar.mjs` (images in a game), and `main-laporan.mjs` (reports, needs a database) in `.claude/skills/verify`.
- To add a setting: add it to `defaults.json` and to `Rules`; a test fails if they differ. The settings screen shows it by itself: [fields](docs/09-configuration.md#fields-of-an-entry).
- The colors named `good` and `bad` avoid a clash with Tailwind's `text-right`.

## Working with Martin

- Talk in Indonesian, in plain words. Martin is not a technical user: do the work yourself and hand over only what truly needs them.
- Ask for every decision as a multiple-choice question (2 to 4 options, the recommended one first), when the app supports it.
- Cloudflare must stay in the free tier, and nothing that costs money is turned on without asking.
- Say plainly what was not tested.

## How to work here

Full rules: [docs/10-development.md](docs/10-development.md). The essentials:

- **Start with `/mulai`** and leave with `/handover`. GitHub is the only source of truth between the tablet and the laptop, and one branch is
  worked on in one place at a time.
- **Never commit to `main`.** One branch and one PR for each small feature or group of small fixes. GitHub refuses direct changes and PRs with failing checks.
- **`/ship` opens the PR,** reviews it, fixes it, and watches the checks. When Martin says "PR", do the same with `/kirim`. At most 3 PRs are open at once.
- **Merge and release only when Martin says so,** for the PR being discussed: "merge" merges it, "tayangkan" merges it and asks Martin in the
  chat to approve the release; after a clear yes, the agent presses Approve. "Oke", "lanjut", or green checks are not such an order: [what Martin's words mean](docs/10-development.md#what-martins-words-mean).
- **Exception: a PR with only files in `docs/`** (backlog included) may be merged by the agent without Martin's word once the checks pass, and is
  then reported: [the exception](docs/10-development.md#docs-only-prs). Rules, skills, and code still wait for "merge".
- **Worktrees only in `.claude/worktrees/<name>`,** removed after the merge with `deploy/clean-worktrees.sh`.
- **In the cloud** (Claude project or web), Martin presses **Create PR** when the agent cannot open one, and `CLAUDE.local.md` is not available:
  [differences](docs/10-development.md#working-in-the-cloud).
- **The main session does the work itself.** It uses a subagent only when that helps: [who does the work](docs/10-development.md#who-does-the-work).
- **Never publish online artifacts** (claude.ai pages, docs, or designs). On the Mac, show mockups and pages on `localhost`. In the cloud, show
  them as images (screenshot, PNG, JPEG) or a PDF.
- **Run `/verify` before a PR,** and say in the PR what was tried. Changes to docs only can skip it.
- **No merge without a completed review.** Another Claude that did not write the code runs `/code-review` (`high`, or `low` for
  small low-risk changes). Fix the real findings, and only then tell Martin it can be merged: [code review](docs/10-development.md#code-review).
- **Collect several merged PRs for each build and deploy,** except for urgent fixes.
- **New ideas go to the backlog first,** not into the current PR. Update its statuses once for a group of PRs.
- **Keep it fast:** group small fixes, run only the affected tests locally, and have at most 3 open PRs: [rules](docs/10-development.md#keeping-it-fast).
- **Every bug fix gets a test.** User-visible changes go in [docs/CHANGELOG.md](docs/CHANGELOG.md).
- **One topic per session.** When the discussion drifts from the session's topic, suggest a new session, run `/handover`, and give Martin a
  ready-to-paste opening message.
- **Keep Khuizzz adjustable.** Hosts are teachers, lecturers, trainers, and instructors from many backgrounds, so an optional feature always gets an
  on/off setting: [feature switches](docs/09-configuration.md#feature-switches).

## Rules for this project

- Docs, code, identifiers, and commits in English. App text in Indonesian. Talk to Martin in Indonesian.
- Never hard-code gameplay rules. Read them from the resolved settings: [docs/09-configuration.md](docs/09-configuration.md).
- The server decides time, score, and state. In a live game, never send the correct answer to any client, phone or laptop, before the reveal (not even when the question closes, because a discussion may follow).
  The only place that may send it otherwise is the question editor, and only to the logged-in owner of the quiz.
- Front end is static files only, with no Worker script, to stay in the Cloudflare free tier.
- Back end is one Go container on Kiri with Supabase Postgres. Only the server connects to it, all tables go in the schema `kuis`, and every
  change is a migration: [docs/06-technical.md](docs/06-technical.md#database). Deployment notes are in `CLAUDE.local.md`.
- Production changes need Martin's approval first. Do not run load tests; 120 concurrent players is simply the limit.
- **UI priorities, in this order:** (1) easy to use, (2) on phones it looks and works like a native app, (3) fun and fancy in a Texas cowboy desert style.
  When two conflict, the higher one wins. Details: [docs/02-screens.md](docs/02-screens.md#priorities).
- The product is **Khuizzz** ("The smartest draw in the West."); the domain and internal names keep `kuis`. Logo, colors, and rules:
  [docs/11-brand.md](docs/11-brand.md). The colors, desert scenes, and answer badges are applied; the rest is K-007 and K-009 in the backlog.
- Before building UI: (1) read the installed UI skills and list the rules you will follow, (2) build with only those rules, (3) say where you
  avoided a generic AI look. When they conflict, this project's own direction wins, then accessibility. Components: Konsta UI on phones.
  The `justinwetch/higagentskills` skill is a candidate; review its content before installing.
- Hosts log in with Google. The admin is the account in `ADMIN_EMAIL`; its value and the Google project to reuse are in `CLAUDE.local.md`.
- **The repo is public.** Never commit keys, `.env` files, email addresses, server addresses, or student data. Private notes go in
  `CLAUDE.local.md`, which git ignores.
- **Check `README.md` before every commit.** Update it in the same commit when a change affects its features, scoring numbers,
  commands, versions, roadmap, status, or screenshots (`docs/images/`, taken from the real app). Never list something as done before it works.
- Keep the docs up to date when a decision changes.

## Useful facts

- `kahoot` help pages block automated reading; do not retry them.
