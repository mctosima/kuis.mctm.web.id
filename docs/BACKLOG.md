# Backlog

The single list of planned work. New ideas start under [Ideas](#ideas-not-approved). [07-phases.md](07-phases.md) explains the phases, and
finished work moves to the [changelog](CHANGELOG.md).

**Last reviewed:** 2026-12-26. Review it whenever a PR is merged and at the start of each phase.

| Field | Meaning |
|---|---|
| Priority | **P0** blocks everything, **P1** needed for the phase, **P2** useful, **P3** nice to have |
| Size | **S** and **M** are one PR each. **L** must be split before work starts |
| Status | **Ready**, **In progress**, **In review**, **Waiting** (for the item or person named), or **Idea** |

IDs are never reused.

## Now

| ID | Item | Priority | Size | Status |
|---|---|---|---|---|
| K-007 | Play the intro when the address is opened directly, once a day on each device, and never from a QR code | P2 | S | Ready |
| K-009 | Voice: a short guide for friendly Indonesian app text with a light cowboy touch | P2 | S | Ready |

## Next: phase 2, quizzes and accounts

| ID | Item | Done when | Priority | Size | Status |
|---|---|---|---|---|---|
| K-073 | Name the shared Google login `mctm.web.id` instead of DALANG, because several projects use it | Google's app name is changed. Google requires a home page and a privacy policy link first, and that policy must cover every project that uses the login; the Khuizzz data page covers only Khuizzz. The real address already shows `mctm.web.id`; only `localhost` shows the old name | P3 | S | Ready |
| K-013 | Host requests and approval | A request emails the admin, who approves or refuses it on the Admin page | P1 | M | Ready. Do K-084 and K-085 first |
| K-017 | Presets and a host's own defaults | A host can apply, save, and reset a preset | P1 | M | Ready |
| K-018 | Paste questions from AI | Valid questions are imported, and invalid ones are marked and can be fixed | P1 | M | Ready |
| K-019 | Images in questions | Images are stored in the `kuis-media` bucket, shrunk in the browser, limits are enforced, errors are clear, and a tap enlarges the image on a phone | P2 | L | Ready. Split it before work starts |
| K-020 | Math (LaTeX) and code in questions, options, and explanations | Both are readable on phones and the projector, load only when used, show in the editor preview, and survive paste from AI: [format](03-quizzes-and-questions.md#math-and-code) | P1 | M | Ready |
| K-021 | Joining settings: generated or real names, required login, email domains | Each option works and is off or neutral by default | P2 | L | Ready |
| K-022 | Nickname filter with extra words from the host | It can be turned off, with a warning | P2 | M | Ready |
| K-023 | Sound effects on the laptop | They can be turned off, and phones stay silent | P3 | S | Ready |
| K-024 | Share a quiz by link | Another host gets their own copy | P3 | S | Ready |
| K-025 | ID number, separate from the name | The host turns it on as optional or required and can change its label and hint; it appears only in the report (K-033, until then it is only stored), never on the projector or other phones: [rules](04-reports.md#id-number) | P1 | M | In review |
| K-026 | Betting with a balance | A host can turn it on instead of confidence levels and set the starting balance, the bet amounts, and what is won or lost: [design](01-gameplay.md#betting-with-a-balance) | P2 | L | Ready. Split it before work starts |

## Later

| ID | Item | Phase | Priority | Size |
|---|---|---|---|---|
| K-030 | Bluff questions: write, guess, and score | 3 | P1 | L |
| K-031 | Hide a bluff and use backup distractors | 3 | P1 | M |
| K-027 | Power-ups, off by default: [design](01-gameplay.md#power-ups) | 3 | P3 | L |
| K-032 | Misconception map | 4 | P1 | M |
| K-033 | Report per question and per player, with CSV export. It must show the [ID number](04-reports.md#id-number) of each player; then the help text of `join.student_id` and the data page `/privasi` change too | 4 | P1 | M |
| K-034 | Follow-up quiz from difficult questions | 4 | P2 | M |
| K-035 | Player profile, history, and account deletion | 4 | P2 | M |
| K-036 | Automatic deletion of old guest data, and the data page `/privasi` says so | 4 | P1 | S |
| K-048 | Open the site to other hosts | 5 | P1 | S |
| K-041 | Nightly backups to the `kuis-backup` bucket and one tested restore | 5 | P1 | M |
| K-043 | Official trademark check for the name | 5 | P2 | S |
| K-044 | Choose a license for the public repo | 5 | P2 | S |

## Known issues

| ID | Issue | Priority | Size | Status |
|---|---|---|---|---|
| K-050 | On a phone-sized screen, the columns of the points table on the teacher's start page touch each other | P3 | S | Ready |
| K-051 | In the prototype test, a phone on the same Wi-Fi kept loading at first and connected later. The cause is unknown, and classroom Wi-Fi may block phones from reaching the laptop | P2 | S | Ready. Check it again on the internet address |
| K-077 | At the end of a game every phone gets a recap with the full text of all questions. For a quiz near the [limits](09-configuration.md#not-host-settings) that is about 200 KB to 1 MB per phone, which may not arrive within the 5 seconds that the server allows per message. Shorten the question text in the recap (`recap` in `server/internal/game/view.go`) | P3 | S | Ready |
| K-081 | On a player's phone, an answer with a very long unbroken word makes its tile wider than the screen (`QuestionBody` in `web/src/player/Question.tsx`) | P3 | S | Ready |
| K-082 | A browser remembers only one game to offer, the one chosen last. Of two live games, the older one is offered again when the newer one is over, but only if its own window is still open. Once that window is closed, no page offers the game any more. The same happens when a newer room was opened by mistake and its tab was closed. Reloading a newly opened second game before its first state arrives also leaves the older game on offer (`HostApp.tsx`). Idea: remember a short list of games, and offer those that still run | P3 | S | Ready |
| K-083 | On phones, the teacher's live screen breaks answers in the middle of words, and squeezes the result page | P3 | S | Ready |
| K-084 | The [slots for whole quizzes](06-technical.md#memory) have no share per host. One host who opens many large lists at once can make others wait, or get `failed`. Idea: at most two of the three slots for one host (`server/bounded.go`) | P3 | S | Ready. Do it before K-013 |
| K-085 | Logging out does not make the browser forget a running game. On a shared laptop, the next person can continue the game of the teacher before them. Forget it at logout, or check on the server that the game belongs to the account | P2 | S | Ready. Do it before K-013 |
| K-086 | In the question editor and the settings, on a busy device: adding two rows quickly leaves the focus on the first new row, and a host who already moved to a button is pulled back (`later()` in `web/src/host/editor/parts.tsx`) | P3 | S | Ready |
| K-088 | After going back to an older server version, games opened by the newer version do not continue, because `restoreGame` (`server/internal/game/restore.go`) refuses settings that it does not know. Idea: filter with `settings.Known`, also for the per-question settings | P3 | S | Ready |
| K-089 | "Data yang disimpan" on the join page opens in the same tab, and coming back loses what was typed (name, ID number, typed code) | P3 | S | Ready |
| K-090 | If the connection drops after the server gives a seat but before the phone receives its token, the retry says that the name is already taken | P3 | S | Ready |

## Ideas, not approved

Not planned until Martin approves them.

| ID | Idea | Why |
|---|---|---|
| K-060 | Choose the words the app uses, such as guru, dosen, or instruktur, and kelas or sesi | The text now assumes "pengajar" and "kelas" |
| K-061 | English UI | Other audiences; all text is already in one file |
| K-062 | A host's own accent color and logo | Schools and training companies |
| K-063 | Extra time for chosen players | Accessibility |
| K-064 | Polls and questions with several correct answers | Both exist in Kahoot and Wayground |
| K-065 | Homework with a deadline | The largest gap compared with Kahoot and Wayground |
| K-066 | Team mode | Large classes and training |
| K-067 | Import questions from a spreadsheet | Existing question banks |

More candidates are in the [Kahoot and Wayground review](research/2026-12-22-kahoot-wayground.md#candidates-for-later).
