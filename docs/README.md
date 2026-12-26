# Khuizzz design

A live classroom quiz that measures understanding, not speed.

**Status (2026-12-25):** Martin tested and approved the phase 1 prototype. Phase 2, quizzes and accounts, has started: games can be saved in the database, and teachers log in and have their own quizzes. The first private release is live since 2026-12-24, where only the admin can host; Martin played it on the tablet and a real phone on 2026-12-25. Two empty R2 buckets are ready.

**Language rule:** docs, code, identifiers, and commits are in English. Everything the user sees in the app is in Indonesian. The exact Indonesian labels are in [02-screens.md](02-screens.md#indonesian-ui-labels).

## Summary

The teacher shows questions on a projector and students answer on their phones. Unlike Kahoot, Khuizzz rewards
players who **understand**, not the fastest ones, and tells the teacher what the class has misunderstood.

| Topic | Decision |
|---|---|
| Product name | **Khuizzz**, with the tagline "The smartest draw in the West." |
| Address | `kuis.mctm.web.id` |
| Primary users | Teachers, lecturers, trainers, and instructors from many backgrounds |
| Hosts | Google login, then approved by the admin (Martin) |
| Players | Game code and nickname; login is optional and saves their history |
| Game controls | All on the laptop that is shown on the projector; no phone remote |
| Capacity | 120 concurrent players in total, across all games |
| Quiz rules | Configurable by the host, with sensible defaults and presets |
| UI language | Indonesian first, structured so English can be added |
| AI question writing | Paste output from any AI; no API cost |
| UI priorities | 1. Easy to use, 2. phones feel like an app, 3. fun, in a Texas cowboy desert style |
| Look | Prototype: Apple style. Next: the [Khuizzz brand](11-brand.md), a speech bubble in a cowboy hat at dusk |

## Contents

| Document | Covers |
|---|---|
| [01-gameplay.md](01-gameplay.md) | Game flow, confidence betting, discussion, bluffs, scoring |
| [02-screens.md](02-screens.md) | Phone and laptop wireframes, visual rules, Indonesian labels |
| [03-quizzes-and-questions.md](03-quizzes-and-questions.md) | Question types, AI paste format, quiz settings |
| [04-reports.md](04-reports.md) | Misconception map, exports, student ID |
| [05-player-and-host-rules.md](05-player-and-host-rules.md) | Disconnects, late joins, full server, host approval |
| [06-technical.md](06-technical.md) | Architecture, data, security, privacy, free-tier limits, backups |
| [07-phases.md](07-phases.md) | Five build phases and what is out of scope |
| [08-risks.md](08-risks.md) | Risks and mitigations |
| [09-configuration.md](09-configuration.md) | Every host setting, its range and default, presets, feature switches |
| [10-development.md](10-development.md) | Development rules, definition of done, versions |
| [11-brand.md](11-brand.md) | Logo, colors, type, where the theme appears, and the intro |
| [BACKLOG.md](BACKLOG.md) | Planned work, known issues, and ideas |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |
| [research/2026-12-22-kahoot-wayground.md](research/2026-12-22-kahoot-wayground.md) | Kahoot and Wayground (Quizizz) review, with sources |

## Latest decisions

2026-12-24:

- The product name is Kuis; it was Geims before. The GitHub repo is public.
- The product is called Khuizzz. The address, the repo, and internal names such as the database schema keep `kuis`.
- UI priorities are ranked, and the look becomes a Texas cowboy desert: [02-screens.md](02-screens.md#priorities).
- The Khuizzz logo, colors, type, and intro are chosen: [11-brand.md](11-brand.md).
- Hosts log in with Google through the existing mctm.web.id setup. The admin is one account, set in `ADMIN_EMAIL`.
- The database is Supabase Postgres instead of SQLite, with automatic migrations: [06-technical.md](06-technical.md#database).
- The first private release comes right after login instead of at the end: [07-phases.md](07-phases.md).
- Deployment is automatic after Martin approves each release, and on since the first one that day: [06-technical.md](06-technical.md#deployment).
- The ID number is called "Nomor ID" in the app instead of NIM, with a hint the host can change: [04-reports.md](04-reports.md#id-number).
- Betting with a balance and power-ups are planned, both optional and off by default: [01-gameplay.md](01-gameplay.md#betting-with-a-balance).
- Development rules, a backlog, and a changelog are in place. Khuizzz must stay adjustable: see [10-development.md](10-development.md).

2026-12-22:

- The student ID field is off until the teacher turns it on, as optional or required.
- Each game starts with an unscored warm-up question that the teacher can skip.
- Revote scoring is a per-quiz setting.
- Gameplay rules are never hard-coded. Hosts can configure them; see [09-configuration.md](09-configuration.md).
