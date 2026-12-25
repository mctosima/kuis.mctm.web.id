# Backlog

The single list of planned work. New ideas start under [Ideas](#ideas-not-approved). [07-phases.md](07-phases.md) explains the phases, and
finished work moves to the [changelog](CHANGELOG.md).

**Last reviewed:** 2026-12-25. Review it whenever a PR is merged and at the start of each phase.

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
| K-040 | **First private release** at `kuis.mctm.web.id` | Only the admin can host, players join with a code, and Martin has played it from the tablet and real phones | P1 | M | In progress: live since 2026-12-24, waiting for Martin to play it |
| K-073 | Name the shared Google login `mctm.web.id` instead of DALANG, because several projects use it | Google's app name is changed. Google requires a home page and a privacy policy link first, and that policy must cover every project that uses the login; the Khuizzz data page covers only Khuizzz. The real address already shows `mctm.web.id`; only `localhost` shows the old name | P3 | S | Ready after K-040 |
| K-013 | Host requests and approval | A request emails the admin, who approves or refuses it on the Admin page | P1 | M | Waiting for K-040 |
| K-015 | Question editor | A host can add, edit, reorder, and delete questions with a live phone preview. Split into K-074 (server, done), K-075 (screen, done), and K-076 | P1 | L | In progress |
| K-076 | Question editor, part 3: live phone preview | The question being edited is shown as players will see it, while typing | P1 | S | In review |
| K-016 | Quiz settings screen | It is built from the server's list of settings, so a new setting appears without new UI code. "Simpan sebagai kuis baru" in the question editor (`copy.ts`) must take the settings of the quiz along, as "Duplikat" does, without ever leaving a copy that looks finished but has the questions of the other window | P1 | M | Ready |
| K-017 | Presets and a host's own defaults | A host can apply, save, and reset a preset | P1 | M | Waiting for K-016 |
| K-018 | Paste questions from AI | Valid questions are imported, and invalid ones are marked and can be fixed | P1 | M | Waiting for K-015 |
| K-019 | Images in questions | Images are stored in the `kuis-media` bucket, shrunk in the browser, limits are enforced, errors are clear, and a tap enlarges the image on a phone | P2 | L | Waiting for K-015 |
| K-020 | Math (LaTeX) and code in questions, options, and explanations | Both are readable on phones and the projector, load only when used, show in the editor preview, and survive paste from AI: [format](03-quizzes-and-questions.md#math-and-code) | P1 | M | Waiting for K-015 |
| K-021 | Joining settings: generated or real names, required login, email domains | Each option works and is off or neutral by default | P2 | L | Waiting for K-016 |
| K-022 | Nickname filter with extra words from the host | It can be turned off, with a warning | P2 | M | Waiting for K-016 |
| K-023 | Sound effects on the laptop | They can be turned off, and phones stay silent | P3 | S | Waiting for K-016 |
| K-024 | Share a quiz by link | Another host gets their own copy | P3 | S | Ready |
| K-025 | ID number, separate from the name | The host turns it on as optional or required and can change its label and hint; it appears only in the report, never on the projector or other phones: [rules](04-reports.md#id-number) | P1 | M | Waiting for K-016 |
| K-026 | Betting with a balance | A host can turn it on instead of confidence levels and set the starting balance, the bet amounts, and what is won or lost: [design](01-gameplay.md#betting-with-a-balance) | P2 | L | Waiting for K-016. Split it before work starts |

## Later

| ID | Item | Phase | Priority | Size |
|---|---|---|---|---|
| K-030 | Bluff questions: write, guess, and score | 3 | P1 | L |
| K-031 | Hide a bluff and use backup distractors | 3 | P1 | M |
| K-027 | Power-ups, off by default: [design](01-gameplay.md#power-ups) | 3 | P3 | L |
| K-032 | Misconception map | 4 | P1 | M |
| K-033 | Report per question and per player, with CSV export | 4 | P1 | M |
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
| K-051 | In the prototype test, a phone on the same Wi-Fi kept loading at first and connected later. The cause is unknown, and classroom Wi-Fi may block phones from reaching the laptop | P2 | S | Waiting for K-040. Check it again on the internet address |
| K-052 | Login and join requests have no limit per IP address yet. Made-up sessions never reach the database, but a flood could still slow the server down, fill its log, and make it fetch Google's keys again and again. The limit must be loose, because a class shares one address: [security](06-technical.md#security) | P2 | S | Ready. Best before K-048 |
| K-077 | At the end of a game every phone gets a recap with the full text of all questions. For a quiz near the [limits](09-configuration.md#not-host-settings) that is about 200 KB to 1 MB per phone, which may not arrive within the 5 seconds that the server allows per message. Shorten the question text in the recap (`recap` in `server/internal/game/view.go`) | P3 | S | Ready |
| K-078 | Nothing limits how many quizzes are saved at once. In a test, 20 full-size saves at the same moment took 272 MB, more than the 256 MB of the server's container. Only an account that may host can do this. Limit how many are decoded at the same time | P2 | S | In review |
| K-079 | While a game is running, opening a quiz title from "Kuis saya" in a second window takes over that game from the first window. It should open the start page of that quiz, which offers to continue the running game | P2 | S | Ready |
| K-080 | On a screen 360 px wide, the teacher's control bar in a live game is cut off: "Tutup ruang" and "Mulai" are partly outside the screen | P2 | S | Ready |
| K-081 | On a player's phone, an answer with a very long unbroken word makes its tile wider than the screen (`QuestionBody` in `web/src/player/Question.tsx`) | P3 | S | Ready |
| K-084 | The [slots for whole quizzes](06-technical.md#memory) have no share per host. One host who opens many large lists at once can make others wait, or get `failed`. Idea: at most two of the three slots for one host (`server/bounded.go`) | P3 | S | Ready. Do it before K-013 |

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
