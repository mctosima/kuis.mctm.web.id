# Backlog

The single list of planned work. New ideas start under [Ideas](#ideas-not-approved). [07-phases.md](07-phases.md) explains the phases, and
finished work moves to the [changelog](CHANGELOG.md).

**Last reviewed:** 2026-12-24. Review it whenever a PR is merged and at the start of each phase.

| Field | Meaning |
|---|---|
| Priority | **P0** blocks everything, **P1** needed for the phase, **P2** useful, **P3** nice to have |
| Size | **S** and **M** are one PR each. **L** must be split before work starts |
| Status | **Ready**, **In progress**, **In review**, **Waiting** (for the item or person named), or **Idea** |

IDs are never reused.

## Now

| ID | Item | Priority | Size | Status |
|---|---|---|---|---|
| K-001 | Test the prototype with real phones on classroom Wi-Fi | P0 | S | Waiting for Martin |
| K-004 | Khuizzz logo, icon, colors, type, and intro prototype: [11-brand.md](11-brand.md) | P1 | M | In review |
| K-005 | Rename the app from Kuis to Khuizzz, with the tagline "The smartest draw in the West." | P1 | S | Waiting for K-004 |
| K-007 | Play the intro when the address is opened directly, once a day on each device, and never from a QR code | P2 | S | Waiting for K-005 |
| K-006 | Apply the brand to the phone and projector screens without making them harder to use | P1 | L | Waiting for K-005. Split it before work starts |
| K-008 | Desert illustrations for the lobby, leaderboard, and final result | P2 | M | Waiting for K-004 |
| K-009 | Voice: a short guide for friendly Indonesian app text with a light cowboy touch | P2 | S | Waiting for K-004 |

## Next: phase 2, quizzes and accounts

| ID | Item | Done when | Priority | Size | Status |
|---|---|---|---|---|---|
| K-010 | Store quizzes and games in Supabase Postgres | An answer is saved before the phone says so, data survives a restart, one slow query does not delay other players, and the server uses its own limited database role | P1 | M | Waiting for K-001 |
| K-011 | Resume a game after a restart | The game is paused at the last question until the teacher presses Lanjutkan | P1 | M | Waiting for K-010 |
| K-012 | Google login for hosts | A host signs in and out; an unverified email is refused; the `ADMIN_EMAIL` account is the admin | P1 | M | Waiting for K-010 |
| K-045 | Release workflow | GitHub builds once, waits for Martin's approval, and deploys the static files to Cloudflare | P1 | M | Waiting for K-012 |
| K-046 | Server image | Each approved release has exactly one published image | P1 | M | Waiting for K-012 |
| K-047 | The VM fetches releases | It runs only the approved image, checks its health, and goes back if it fails | P1 | M | Waiting for K-046 |
| K-042 | Page that explains what data is stored | It is linked from the login page and matches what the app really stores | P1 | S | Waiting for K-012 |
| K-040 | **First private release** at `kuis.mctm.web.id` | Only the admin can host, players join with a code, and Martin has played it from the tablet and real phones | P1 | M | Waiting for K-042, K-045, K-047 |
| K-013 | Host requests and approval | A request emails the admin, who approves or refuses it on the Admin page | P1 | M | Waiting for K-040 |
| K-014 | My quizzes | A host can create, rename, duplicate, and delete their own quizzes only | P1 | M | Waiting for K-012 |
| K-015 | Question editor | A host can add, edit, reorder, and delete questions with a live phone preview | P1 | L | Waiting for K-014 |
| K-016 | Quiz settings screen | It is built from the server's list of settings, so a new setting appears without new UI code | P1 | M | Waiting for K-014 |
| K-017 | Presets and a host's own defaults | A host can apply, save, and reset a preset | P1 | M | Waiting for K-016 |
| K-018 | Paste questions from AI | Valid questions are imported, and invalid ones are marked and can be fixed | P1 | M | Waiting for K-015 |
| K-019 | Images in questions | Images are stored in the `kuis-media` bucket, shrunk in the browser, limits are enforced, and errors are clear | P2 | L | Waiting for K-015 |
| K-020 | Math and code in questions | Both are readable on phones and the projector, and load only when used | P2 | M | Waiting for K-015 |
| K-021 | Joining settings: generated or real names, student ID, required login, email domains | Each option works and is off or neutral by default | P2 | L | Waiting for K-016 |
| K-022 | Nickname filter with extra words from the host | It can be turned off, with a warning | P2 | M | Waiting for K-016 |
| K-023 | Sound effects on the laptop | They can be turned off, and phones stay silent | P3 | S | Waiting for K-016 |
| K-024 | Share a quiz by link | Another host gets their own copy | P3 | S | Waiting for K-014 |

## Later

| ID | Item | Phase | Priority | Size |
|---|---|---|---|---|
| K-030 | Bluff questions: write, guess, and score | 3 | P1 | L |
| K-031 | Hide a bluff and use backup distractors | 3 | P1 | M |
| K-032 | Misconception map | 4 | P1 | M |
| K-033 | Report per question and per player, with CSV export | 4 | P1 | M |
| K-034 | Follow-up quiz from difficult questions | 4 | P2 | M |
| K-035 | Player profile, history, and account deletion | 4 | P2 | M |
| K-036 | Automatic deletion of old guest data | 4 | P1 | S |
| K-048 | Open the site to other hosts | 5 | P1 | S |
| K-041 | Nightly backups to the `kuis-backup` bucket and one tested restore | 5 | P1 | M |
| K-043 | Official trademark check for the name | 5 | P2 | S |
| K-044 | Choose a license for the public repo | 5 | P2 | S |

## Known issues

| ID | Issue | Priority | Size | Status |
|---|---|---|---|---|
| K-050 | On a phone-sized screen, the columns of the points table on the teacher's start page touch each other | P3 | S | Ready |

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
