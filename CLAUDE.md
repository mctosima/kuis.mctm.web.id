# Kuis (local folder: mcthoot)

Live classroom quiz with confidence betting, discuss-and-revote, and player-written bluffs.
Read [docs/README.md](docs/README.md) first; it links to every design document.

## Status (2026-12-24)

- **Phase 1, the prototype, is built** and waits for Martin's test with real phones. See [docs/07-phases.md](docs/07-phases.md)
  for what it covers and leaves out. **Public** repo: `mctosima/kuis.mctm.web.id`. Nothing is deployed or changed on the VM, Cloudflare, or R2.
- Next step after his approval: phase 2, quizzes and accounts.

## Code

- `server/`: Go. `internal/settings` (`defaults.json`, validation), `internal/game` (state machine, scoring, views), `main.go`, `socket.go`.
- `web/`: React. `src/player`, `src/host`, `src/strings.ts` (all UI text), `src/useGame.ts` (connection).
- Run: double-click `start.command`, or `npm run build` in `web/`, then `go run .` in `server/`. Teacher page: `http://localhost:3109/host`.
- Test: `go test ./...` in `server/`; `npm run build` in `web/` also type-checks.
- To add a setting: add it to `defaults.json` and to `Rules`; a test fails if they differ.
- The colors named `good` and `bad` avoid a clash with Tailwind's `text-right`.

## Rules for this project

- Docs, code, identifiers, and commits in English. App text in Indonesian. Talk to Martin in Indonesian.
- Never hard-code gameplay rules. Read them from the resolved settings: [docs/09-configuration.md](docs/09-configuration.md).
- The server decides time, score, and state. Never send the correct answer to any client before the reveal (not even when the question closes, because a discussion may follow).
- Front end is static files only, with no Worker script, to stay in the Cloudflare free tier.
- Back end is one Go container on Kiri with SQLite. Deployment notes are in `CLAUDE.local.md`.
- Production changes need Martin's approval first. Do not run load tests; 120 concurrent players is simply the limit.
- **UI priorities, in this order:** (1) easy to use, (2) on phones it looks and works like a native app, (3) clean looks.
  When two conflict, the higher one wins. Details: [docs/02-screens.md](docs/02-screens.md#priorities).
- Before building UI, follow the three UI steps in Martin's global CLAUDE.md. Style: Apple (Konsta UI on phones).
  The `justinwetch/higagentskills` skill is a candidate; review its content before installing.
- Hosts log in with Google. The admin is the account in `ADMIN_EMAIL`; its value and the Google project to reuse are in `CLAUDE.local.md`.
- **The repo is public.** Never commit keys, `.env` files, email addresses, server addresses, or student data. Private notes go in
  `CLAUDE.local.md`, which git ignores.
- **Check `README.md` before every commit.** Update it in the same commit when a change affects its features, scoring numbers,
  commands, versions, roadmap, status, or screenshots (`docs/images/`, taken from the real app). Never list something as done before it works.
- Keep the docs up to date when a decision changes.

## Useful facts

- `kahoot` help pages block automated reading; do not retry them.
