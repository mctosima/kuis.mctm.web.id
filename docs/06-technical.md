# Technical design

## Architecture

```
phone / laptop --> kuis.mctm.web.id         Cloudflare, static files (React)
               --> kuis-api.mctm.web.id     Tunnel --> Go on Kiri --> Supabase Postgres
               --> kuis-media.mctm.web.id   R2 (kuis-media), question images
                                            private R2 bucket (kuis-backup), daily backups
```

| Part | Choice |
|---|---|
| Front end | React 19, Vite, TypeScript, Tailwind 4, Konsta UI |
| Math and code | KaTeX and Shiki, loaded only when a question needs them |
| Hosting | Cloudflare Workers Static Assets, with no Worker script |
| Back end | Go, one Kiri container, on a free local port chosen at release |
| Live game | WebSocket (`coder/websocket`) |
| Database | Supabase Postgres 17 (Seoul, free plan), used only by the Go server |
| Login | Redirect to Google and back to `/masuk` with state and nonce; Go verifies the ID token and `email_verified`, then sets a session cookie. Reuses the existing Google setup of mctm.web.id |
| Email | Resend, only for host requests |

## Deployment

Decided by Martin on 2026-12-24: automatic, but only after he approves it. Not built yet (K-045 to K-047 in the [backlog](BACKLOG.md)).

```
merge PRs --> GitHub Actions: test, build --> Martin presses Approve --+--> Cloudflare: static files
                                                                       +--> the VM fetches the approved image and starts it
```

- One release contains several merged PRs. Approval works from a phone or tablet through a protected GitHub environment, `production`.
- **The VM fetches releases; GitHub never logs in to the VM.** The VM is on a private network, and its password must not leave Martin's devices.
- The VM runs only the exact image that was approved, and goes back to the previous one if the health check fails.
- Until this exists, trial runs happen on the Mac, and any production change needs Martin's approval first.

### Where secrets live

| Value | Place | Needed from |
|---|---|---|
| Cloudflare token, limited to deploying this site | GitHub environment `production` | K-045 |
| `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL` | Settings file on the VM, readable only by root | K-012 |
| `RESEND_API_KEY` | Same file | K-013 |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, limited to the two Khuizzz buckets | Same file | K-019 |
| `SUPABASE_DB_URL`, `SUPABASE_DB_PASSWORD` | GitHub environment `production` for migrations (set on 2026-12-24); the settings file on the VM for the server | K-010 |

Never put any of these in the repo, in a Claude project, or in a cloud environment's variables. Development and tests must work without them.

## Game states

The server alone decides time, score, and state. Laptops and phones only display them.

```
lobby -> question -> closed -> result -> next question ... -> finished
                     |    ^
                     v    |
              discussion -> revote

bluff question: write_bluffs -> guess -> result
```

- The warm-up is the first question with a `warmup` flag, not a separate state. It is never scored.
- After a revote, `closed` shows both distributions, still without the correct answer.
- Every state has a `phase_id`. Clicks carry it, and the server ignores a click meant for an earlier state.
- A question closes early only when every connected player has answered. A phone that just dropped is waited for (8 seconds).

| Direction | Messages |
|---|---|
| Phone to server | `join`, `answer` (without `level` it is a draft that counts if time runs out), `bluff` |
| Laptop to server | `start`, `close`, `add_time`, `discuss`, `revote`, `reveal`, `next`, `skip_warmup`, `hide_bluff`, `lock`, `kick`, `end` |
| Server to clients | `joined` (reconnect token), `state` (full snapshot after every change), `beat` (clock, every 10 seconds), `error` |

## Configuration

Gameplay code reads every rule from the game's resolved settings, never from constants. Tests must include non-default
settings. See [09-configuration.md](09-configuration.md) for the schema and precedence.

## Database

Martin chose Supabase instead of SQLite on 2026-12-24. The database is still empty; the prototype keeps games in memory until K-010.

- **Only the Go server connects.** Browsers never use Supabase directly, so the publishable key is not needed. Otherwise a player could read
  the correct answers.
- **Every table goes in the schema `kuis`, never in `public`,** because Supabase serves `public` to browsers. A check fails if this is broken.
- **Expect about 0.1 second per query** from Indonesia. Write answers without blocking the game for other players, and group writes when possible.
- Connect through the session pooler. The direct address is IPv6 only, which GitHub Actions cannot reach.
- **Free plan:** 500 MB, no automatic backups, and a project is paused after about a week with little activity. The nightly backup (K-041)
  therefore matters more, and also keeps the project active.

### Migrations

1. Add a file with `supabase migration new <name>` in `supabase/migrations/`. Never edit one that has been merged; add a new one.
2. Every PR applies all migrations to an empty test database and runs `supabase/check.sql`.
3. After the merge, the **Migrate database** workflow waits for Martin's approval on GitHub and then updates Supabase.

A migration must also work with the server version that is still running: add first, remove in a later release. This works the same from the
Mac and from a Claude project, which needs no database password.

## Data

| Table | Content |
|---|---|
| `users` | Email, name, photo, role (player, host, admin) |
| `host_requests` | Requester, institution, status |
| `sessions` | Login sessions (only a hash of the token is stored) |
| `quizzes`, `questions` | Quiz settings, question content, correct answer, explanation, backup distractors |
| `presets` | A host's own defaults and saved presets |
| `images` | R2 key, size, owner |
| `games` | Code, host, state, snapshot of questions and settings at play time |
| `players` | Nickname, student ID if requested, account if logged in, score |
| `answers` | Question, round, option, confidence, time, points |
| `bluffs` | Author, text, number fooled, hidden or not |

Questions are copied when a game starts, so editing a quiz never breaks old reports. Each answer is saved to the database
before the phone is told it was saved.

## Security

- The correct answer is never sent to phones or the laptop before the reveal, so it cannot be read from the browser.
- Only the owning host can control a game. The Admin page is only for the Google account set in `ADMIN_EMAIL` on the server.
- Rate-limit code attempts and connections per IP address, but loosely, because a whole class usually shares one Wi-Fi address.
- The server checks image type and size. User text is always rendered as text, never as HTML or code.
- WebSocket and API requests are accepted only from the Khuizzz origin.
- The container runs without extra privileges and with a memory limit, per the VM rules.

## Privacy

- Guests: nickname, student ID, and answers are deleted after 90 days, or sooner if the host chooses. Per-question summaries stay, without names.
- Logged-in users: history is kept until they delete their account from the Profile page.
- A short page explains what is stored. There are no ad trackers.

## Staying in the Cloudflare free tier

| Service | Free limit | Expected Khuizzz usage |
|---|---|---|
| Static files | Unlimited | Safe, because there is no Worker script |
| R2 storage | 10 GB | Capped at 2 GB, about 10,000 images of 200 KB |
| R2 writes (Class A) | 1 million per month | One per image, plus daily backups |
| R2 reads (Class B) | 10 million per month | A 120-player class with 20 images = 2,400 |

The R2 limits are shared with Martin's other projects, so check account usage before release. Images are shrunk in
the browser and uploaded through the Go API, which enforces the 2 GB cap and rejects uploads with a clear message.

**Buckets:** `kuis-media` (question images) and `kuis-backup` (database backups) were created on 2026-12-24. Both are empty and private.
`kuis-media` gets its public address with K-019; `kuis-backup` always stays private. On that day all projects together used about
4 GB of the free 10 GB.

## Backups

Every night the database is copied to `kuis-backup` and kept for 14 days. Test a restore once before release.
