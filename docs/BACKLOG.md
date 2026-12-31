# Backlog

The single list of planned work. New ideas start under [Ideas](#ideas-not-approved). [07-phases.md](07-phases.md) explains the phases, and
finished work moves to the [changelog](CHANGELOG.md).

**Last reviewed:** 2026-12-31. Review it whenever a PR is merged and at the start of each phase.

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
| K-013a | Host requests: the server | An account can ask to host, and only the admin can approve, refuse, and take access away. The admin gets an email, and so does an account that is approved: [rules](05-player-and-host-rules.md#asking-to-host) | P1 | M | In review |
| K-013b | Host requests: the screens | The form "Ajukan jadi host", and the Admin page with the switch, the requests, and the hosts. A teacher who lost access gets back to a running game after a reload. The data page says what is stored, and that Resend sends the mail. Then Resend is set up on the VM | P1 | M | Ready, after K-013a |
| K-102 | Server and R2 usage on the Admin page | The admin sees how full the server, the database, and the images are | P3 | S | Ready, after K-013b |
| K-021 | Joining settings: generated or real names, required login, email domains | Each option works and is off or neutral by default. The preset Santai uses generated nicknames | P2 | L | Ready |
| K-022 | Nickname filter with extra words from the host | It can be turned off, with a warning | P2 | M | Ready |
| K-023 | Sound effects on the laptop | They can be turned off, and phones stay silent. The preset Ujian singkat turns them off | P3 | S | Ready |
| K-024 | Share a quiz by link | Another host gets their own copy | P3 | S | Ready |
| K-026 | Betting with a balance | A host can turn it on instead of confidence levels and set the starting balance, the bet amounts, and what is won or lost: [design](01-gameplay.md#betting-with-a-balance) | P2 | L | Ready. Split it before work starts |

## Later

| ID | Item | Phase | Priority | Size |
|---|---|---|---|---|
| K-030 | Bluff questions: write, guess, and score | 3 | P1 | L |
| K-031 | Hide a bluff and use backup distractors | 3 | P1 | M |
| K-027 | Power-ups, off by default: [design](01-gameplay.md#power-ups) | 3 | P3 | L |
| K-032 | Misconception map | 4 | P1 | M |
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
| K-082 | Reloading a newly opened second game before its first state arrives leaves the older of two live games on offer. The newer one is offered when the older one is over (`HostApp.tsx`) | P3 | S | Ready |
| K-083 | On phones, the teacher's live screen breaks answers in the middle of words, and squeezes the result page | P3 | S | Ready |
| K-086 | In the question editor and the settings, on a busy device: adding two rows quickly leaves the focus on the first new row, and a host who already moved to a button is pulled back (`later()` in `web/src/host/editor/parts.tsx`) | P3 | S | Ready |
| K-087 | Prices joined by some other signs are read as formulas: `10$x2=20$`, `10$*2=20$`, `10$×2=20$`, `10$<20$`, and `10$>5$`. Until then, `\$` keeps them text. Idea: add the signs to `AFTER_MONEY` in `web/src/rich/parse.ts`, and to the same rule in `server/internal/game/rich.go` | P3 | S | Ready |
| K-088 | After going back to an older server version, games opened by the newer version do not continue, because `restoreGame` (`server/internal/game/restore.go`) refuses settings that it does not know. Idea: filter with `settings.Known`, also for the per-question settings | P3 | S | Ready |
| K-089 | "Data yang disimpan" on the join page opens in the same tab, and coming back loses what was typed (name, ID number, typed code) | P3 | S | Ready |
| K-090 | If the connection drops after the server gives a seat but before the phone receives its token, the retry says that the name is already taken | P3 | S | Ready |
| K-092 | "Tempel dari AI", rare AI mistakes: `Jum\'at` keeps a visible backslash. A real line break in front of `u` or `i` inside `$$…$$` gets an extra backslash when `\\{` is there too. JSON in single quotes, or with `>` in front of its lines, is refused with a message (`web/src/host/editor/paste.ts`) | P3 | S | Ready |
| K-093 | "Simpan sebagai kuis baru" can put the copy into the account of another teacher, when the accounts switch while it is running, or when the browser does not tell the window about the login. The save does not say whose page it came from. The images of the questions stay behind (K-019b), but everything else goes along. Idea: let the server refuse it, as it already does for presets (`server/presets.go`) | P3 | S | Ready |
| K-094 | Rare: deleting a quiz at the very moment that one of its running games is saved can end in a database deadlock. The game is saved anyway, but the deletion may fail with a message, and works when tried again (`changeQuiz` in `server/internal/store/quizzes.go`). Idea: try again there once | P3 | S | Ready |

## Ideas, not approved

Not planned until Martin approves them.

| ID | Idea | Why |
|---|---|---|
| K-060 | Choose the words the app uses, such as guru, dosen, or instruktur, and kelas or sesi | The text now assumes "pengajar" and "kelas" |
| K-061 | English UI | Other audiences; all text is already in one file |
| K-062 | A host's own accent color and logo | Schools and training companies |
| K-097 | An animation when the winners are shown, on the podium of the final result | A bigger ending; the final result now appears without motion. Plays only when `podium.enabled` is on, and not with reduced motion |
| K-098 | Background music, for example in the lobby and while players answer | A livelier room. On the laptop only, with its own on/off setting, next to the sound effects (K-023). It needs music that we may use, and must not sound like Kahoot |
| K-099 | A theme or header image above the questions, chosen from a few ready-made templates | Quizzes look different from each other. To decide first: question screens are [plain on purpose](11-brand.md#rules) now. It is separate from the image of a question (K-019c) |
| K-100 | Motion in a few places that adds competitive tension, such as the last seconds of the clock, the reveal, and places changing on the leaderboard | A more exciting game. It never delays answering, can be turned off, and respects reduced motion |
| K-063 | Extra time for chosen players | Accessibility |
| K-064 | Polls and questions with several correct answers | Both exist in Kahoot and Wayground |
| K-065 | Homework: a self-run mode without a teacher. Players open the quiz by link or code and answer at their own pace. The teacher sets a deadline and the number of attempts, and the scores are saved in the [report](04-reports.md) | Asked for by Martin (2026-12-31), and the largest gap compared with Kahoot and Wayground. A discussion needs a class, so it does not apply here. To decide first: how a player is recognized (name, ID number, or login), because the number of attempts depends on it; which attempt counts (best, last, or average); a time limit; what happens after the deadline; and when the answers are shown |
| K-101 | Question bank: a teacher keeps questions in pools, and a quiz takes a chosen number from each, such as 5 from "Easy" and 3 from "Hard". In homework, each player gets their own draw | Asked for by Martin (2026-12-31), as part of homework (K-065). Makes copying harder, and a new attempt can have other questions. The order of questions and options can already be shuffled: [`shuffle_questions` and `shuffle_options`](09-configuration.md); homework should use them too. To decide first: whether a live game also draws, once for the whole class; whether a new attempt draws again; and how the report compares players who got different questions |
| K-066 | Team mode | Large classes and training |
| K-067 | Import questions from a spreadsheet | Existing question banks |
| K-095 | A description of the image, written by the teacher | Players who cannot see the image hear only "Gambar soal" from their screen reader |
| K-096 | A short reading time before the options open | Phones on a slow connection could load the image before the clock starts; now it loads while the clock runs |

More candidates are in the [Kahoot and Wayground review](research/2026-12-22-kahoot-wayground.md#candidates-for-later).
