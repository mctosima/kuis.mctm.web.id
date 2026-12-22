# Geims (repo folder: mcthoot)

Live classroom quiz with confidence betting, discuss-and-revote, and player-written bluffs.
Read [docs/README.md](docs/README.md) first; it links to every design document.

## Status (2026-12-22)

- **Phase 1, the prototype, is built** and waits for Martin's test with real phones. See [docs/07-phases.md](docs/07-phases.md)
  for what it covers and leaves out. Private repo: `mctosima/mcthoot`. Nothing is deployed or changed on the VM, Cloudflare, or R2.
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
- Back end is one Go container on Kiri with SQLite. Follow the `ifvm-deploy-kiri` skill in `~/Developer/mct_agent_config`.
- Production changes need Martin's approval first. Do not run load tests; 120 concurrent players is simply the limit.
- Before building UI, follow the three UI steps in Martin's global CLAUDE.md. Style: Apple (Konsta UI on phones).
  The `justinwetch/higagentskills` skill is a candidate; review its content before installing.
- Keep the docs up to date when a decision changes.

## Useful facts

- Port 3109 on the VM was unused on 2026-12-22. Ports 3101–3103, 3105–3108, and 3115 were taken.
- Reusable patterns: Google ID token check in `~/Developer/new_tasys/api/internal/auth/google.go`; Go + SQLite + deploy scripts in
  `~/Developer/mct-cal/backend`; WebSocket relay in `~/Developer/theology-wiki/relay`.
- `kahoot` help pages block automated reading; do not retry them.
