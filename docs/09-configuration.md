# Quiz configuration

**Principle:** anything about how a quiz is played is a setting the host can change. Do not hard-code it in the server
or the UI. The numbers in the other documents are defaults, and this file is the source of truth for them.

## How it works

- All defaults live in one versioned file, `defaults.json`, embedded in the Go server. The API serves the schema (type, range, default,
  Indonesian label, help text), and the UI builds its settings screens from it. The front end holds no copy of the defaults.
- **A new setting of an existing type needs no change in `web/`:** only `defaults.json` and `Rules`. The types are `bool`, `int`, `enum`, `text`, `levels`, and
  `question`. The [fields of an entry](#fields-of-an-entry) are below.
- Values are resolved in this order; later ones win:
  1. Khuizzz defaults
  2. Quiz settings
  3. Question overrides (marked **Q** below), which have no screen yet
  4. Changes made just before starting a game (not built)
- **[Presets](#presets) and a host's own defaults are no layer of their own.** Their values are copied into the settings of a quiz, when the host picks a preset or makes a
  new quiz. Changing or deleting a preset later never changes a quiz.
- The server validates and stores the final values with the game, so later edits never change a running game or an old report.
- **Warn, do not block.** If a legal choice weakens the quiz, explain why and let the host continue.

### Fields of an entry

| Field | Meaning |
|---|---|
| `group`, `common` | The heading it is under. `common` puts it at the top instead of under "Lanjutan" |
| `label`, `help`, `unit` | What the host reads. The unit follows a number |
| `min`, `max` | Range of a number or of the points of a level. For a text, `max` is the number of characters |
| `may_be_empty` | A text that the host may leave empty. Any other text must have at least one character |
| `min_items`, `max_items`, `max_label` | How many confidence levels there can be, and how long a name |
| `values` | The choices of an `enum`, each with a label |
| `null_label`, `start` | The name of "no value", such as "Tanpa batas", and the first number to offer when that is the default |
| `needs` | The setting, and its values, without which this one does nothing. The screen then says so instead of showing the control |
| `not_above` | Another number that this one may not be above |
| `warn` | A value that is allowed but can weaken the quiz, and the text that explains it |
| `per_question` | Marked **Q** below |

## Feature switches

Hosts teach in many settings, so nobody should have to use a feature that does not suit their class.

- Every optional feature has an on/off setting. Turning it off removes it from every screen, not only from the scoring.
- The game must still make sense with any combination of features off. Test at least the default, and the new feature on its own and off.
- Add the switch in the same PR as the feature: `defaults.json`, `Rules`, and the tables below.
- Words that depend on the audience, such as the name of the ID number, are settings too (`join.student_id_label`).
- [Math and code](03-quizzes-and-questions.md#math-and-code) need no switch: they appear only where the teacher types their marks, and `\$` is a normal dollar sign.
- What protects the server or the players is [not a host setting](#not-host-settings).

## Settings

### Scoring

| Key | Values | Default |
|---|---|---|
| `confidence.enabled` **Q** | on, off | on |
| `confidence.levels` | 2 to 4 levels, each with its own label of up to 24 characters, points if correct, points if wrong (−5000 to 5000) | Ragu 400/0, Cukup yakin 700/−200, Yakin 1000/−800 |
| `confidence.on_timeout` | lowest level, discard answer | lowest level |
| `points.correct`, `points.wrong` **Q** | −5000 to 5000; used when confidence is off | 1000, 0 |
| `points.multiplier` **Q** | 0 (unscored), 1, 2, 3 | 1 |
| `speed_bonus.max` **Q** | 0 to 1000; falls linearly to 0 at the time limit; correct answers only | 0 |
| `score.floor_at_zero` | on, off; affects only the displayed total | off |
| `tie_break` | total answer time, number correct, shared rank | total answer time |

Warn when a confidence level is never the best choice at any probability, or when guessing at the highest level pays
off. Show the host the probability range in which each level is best.

### Betting with a balance

Planned (K-026). The numbers are proposals until it is built. Turning it on replaces the confidence step.

| Key | Values | Default |
|---|---|---|
| `wager.enabled` | on, off | off |
| `wager.start_balance` | 0 to 100000 | 1000 |
| `wager.amounts` | 2 to 4 amounts, 1 to 100000 | 100, 300, 500 |
| `wager.win_percent` | 0 to 500% of the bet, added when correct | 100% |
| `wager.lose_percent` | 0 to 100% of the bet, taken when wrong | 100% |
| `wager.empty_balance` | free bet of the lowest amount, no points until the end | free bet |

### Power-ups

Planned (K-027). The numbers are proposals until it is built.

| Key | Values | Default |
|---|---|---|
| `power_ups.enabled` | on, off | off |
| `power_ups.types` | any of 50:50, double, shield | all three |
| `power_ups.per_player` | 1 to 10 per game | 3 |

### Time and pacing

| Key | Values | Default |
|---|---|---|
| `time_limit` **Q** | 5 to 600 seconds, or no limit | 30 seconds |
| `add_time_step` | 5 to 120 seconds | 15 seconds |
| `close_when_all_answered` | on, off | on |
| `auto_advance` | off, or 3 to 60 seconds after each result | off |
| `warmup.enabled` | on, off | on |
| `warmup.question` | built-in, or one written by the host | built-in |

### Discussion and revote

| Key | Values | Default |
|---|---|---|
| `discussion.enabled` **Q** | on, off | on |
| `discussion.suggest_min`, `suggest_max` | 0 to 100% correct | 30%, 70% |
| `discussion.duration` **Q** | 15 to 600 seconds, or no limit | 120 seconds |
| `discussion.prompt` | text | Kelas terbelah. Yakinkan teman di sebelahmu |
| `discussion.show_distribution` | on, off; warn when on | off |
| `revote.scoring` | `half_half`, `last`, `first`, `unscored` | `half_half` |
| `revote.time_limit` | same as question, or 5 to 600 seconds | same as question |

### Bluffs

| Key | Values | Default |
|---|---|---|
| `bluff.write_time` **Q** | 15 to 300 seconds | 45 seconds |
| `bluff.guess_time` **Q** | 5 to 300 seconds | 30 seconds |
| `bluff.max_shown` **Q** | 2 to 7 | 4 |
| `bluff.points_correct` | 0 to 5000 | 700 |
| `bluff.points_per_fooled`, `bluff.max_fooled_points` | 0 to 5000 | 100, 500 |
| `bluff.points_wrote_truth` | 0 to 5000 | 700 |
| `bluff.show_author` | on, off | on |
| `bluff.min_backup_distractors` | 0 to 5 | 3 |

### Display

| Key | Values | Default |
|---|---|---|
| `question_on_phone` | on, off | on |
| `shuffle_questions` | on, off | off |
| `shuffle_options` | off, same order for everyone, different per player | off |
| `reveal.correct_answer` **Q** | after each question, at the end, never | after each question |
| `reveal.explanation` | on, off | on |
| `leaderboard.show` | after each question, at the end, never | after each question |
| `leaderboard.size` | 3 to 20 | 5 |
| `podium.enabled` | on, off | on |
| `phone.show_rank` | on, off | on |
| `sound.enabled` | on, off | on |

With a different option order per player, the projector shows the options without letters.

### Joining and privacy

| Key | Values | Default |
|---|---|---|
| `join.identity` | nickname, generated nickname, real name | nickname |
| `join.student_id` | off, optional, required | off |
| `join.student_id_label` | text of up to 40 characters | Nomor ID |
| `join.student_id_hint` | text of up to 120 characters, may be empty | Misalnya NIM atau nomor induk siswa |
| `join.login` | optional, required | optional |
| `join.email_domains` | list of domains; needs required login | none |
| `join.late` | allowed, blocked | allowed |
| `join.max_players` | 1 to the server limit | server limit |
| `filter.profanity` | on, off; warn when off | on |
| `filter.extra_words` | list | none |
| `guest_data_days` | 1 to 90 | 90 |

With `join.student_id` off, its label and hint do nothing. What happens to the number is in [04-reports.md](04-reports.md#id-number).

### Reports

| Key | Values | Default |
|---|---|---|
| `report.difficult_below` | 0 to 100% correct | 35% |
| `report.sure_level` | which confidence levels count as "sure" | highest level |
| `report.grade_round` | first, last, best round for the number correct | last |

Only `report.grade_round` is built. It does nothing without a revote, and never changes points: [what counts](04-reports.md#the-report).

## Presets

A preset only fills in settings; everything stays editable. The built-in ones are in `defaults.json` under `presets` (`key`, `label`, `help`, and `values`, only what differs
from the defaults). The server checks them when it starts and sends them, so `web/` has no copy.

| Preset (UI label) | Differences from the defaults |
|---|---|
| Classroom (Kelas) | None |
| Quick test (Ujian singkat) | Confidence, warm-up, discussion, leaderboard, and podium off; options shuffled per player; ID number required; answers revealed at the end |
| Relaxed (Santai) | Confidence off, so a wrong answer costs nothing (points 1000/0) |
| Race (Balapan) | Confidence and discussion off; speed bonus 500 |
| Strict confidence (Keyakinan ketat) | Levels 300/0, 600/−600, 900/−1800, the ratio used by certainty-based marking |

"Santai" has no confidence levels without a minus, because then the highest level would always be the best choice.

**Settings that do not exist yet** are added to a preset in the PR that builds them:

| Preset | Add | With |
|---|---|---|
| Ujian singkat | `sound.enabled`: off | K-023 |
| Santai | `join.identity`: generated nickname | K-021 |

- **Applying** resets every setting to its default and then sets the values of the preset. Settings of the types `text` and `question` are the host's own words, such as the
  warm-up question, or the label and hint of the ID number: they stay as they are in the quiz, unless the preset has its own value. The built-in presets have none.
  Whether the quiz asks for an ID number (`join.student_id`) is a rule like any other, so every preset sets it.
- **A preset is active** when applying it would change nothing. When several are, the host's own come first. Texts and names of levels are compared as the
  server stores them, so an extra space makes no difference.
- **Own presets:** a host saves the settings on the page under a name, and can apply, replace, rename, and delete it. Names are unique for each host, ignoring case.
- **The host's own defaults** are the one preset marked "Pakai untuk kuis baru". A new, empty quiz starts with a copy of it. Copies of a quiz keep their own settings, and existing
  quizzes never change. Without the mark, new quizzes start with the Khuizzz defaults. "Kembalikan ke bawaan" always means the Khuizzz defaults.

## Settings screen

How it looks and works is in [02-screens.md](02-screens.md#quiz-settings).

- Show the active preset and the few common settings first: confidence, revote scoring, time limit, student ID (K-025), leaderboard.
- Put the rest under "Lanjutan", grouped as above, with a search box and a "Kembalikan ke bawaan" button.
- Mark settings that differ from the default, and show a one-line summary before the game starts.

## Not host settings

These protect the server or the players, so only the server configuration (Martin) can change them:

- 100 questions per quiz, and 2000 characters for a question, 300 for an option, and 2000 for an explanation. They are in
  `server/internal/library` and `server/internal/settings`, and the server sends them to the editor. They also count for the warm-up question.
- 30,000 characters for all question texts together in the recap on phones, so it arrives in time. Up to that, every question
  is complete. Above it, questions longer than 300 characters are shortened to 300. Both numbers are constants in
  `server/internal/game/shorten.go`. Options are not shortened, because two long ones could then look the same.
- 20 characters for a nickname and 40 for an ID number (`Limits` in `server/internal/game/hub.go`).
- 20 own presets per host, with names of up to 40 characters (`server/internal/library`).
- For [images](06-technical.md#images): JPEG or PNG, at most 500 KB and 1600 pixels on the longest side, 1000 images per host, and 2 GB for all hosts together. They are in
  `server/internal/images/images.go`. At most 3 are uploaded at once, of which 2 by one host.
- The 120-player total, 200 quizzes per host, [limits per address](06-technical.md#limits-per-address), and session length.
- How many whole quizzes are handled at once (3, of which 2 for one host), and how many bytes of quizzes may be on their way at once (about 21 MB, a quarter of it for one host):
  [memory](06-technical.md#memory). They are in `server/bounded.go`.
- Reconnect hold (5 minutes) and abandoned-game timeout (30 minutes), because they keep seats occupied.
- Host approval.
- The 90-day maximum for guest data. Hosts can only shorten it.
- Hiding the correct answer until the reveal, and keeping student IDs off the projector and other phones.
