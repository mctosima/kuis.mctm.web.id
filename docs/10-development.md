# Development rules

Approved by Martin on 2026-12-24. They apply to everyone who changes this repo, including AI agents.

## Principles

1. **Adjustable by default.** Kuis is for teachers, lecturers, trainers, and instructors from many backgrounds. Do not assume one
   way of teaching, one school level, or one subject.
2. **Never hard-code a choice.** If someone may want a feature on or off, it gets a setting. See
   [Feature switches](09-configuration.md#feature-switches).
3. **Good defaults first.** More options must not make the first game harder to start. Rare options go under "Lanjutan".
4. **UI priorities:** easy to use, then app-like on phones, then fun in a Texas cowboy desert style. See [02-screens.md](02-screens.md#priorities).

## From idea to release

| Step | Rule |
|---|---|
| 1. Idea | Goes into the [backlog](BACKLOG.md) first, even in the middle of other work |
| 2. Branch | `main` always works. No direct changes: every change starts on its own branch, such as `feat/…`, `fix/…`, `docs/…`, `ci/…` |
| 3. Build | One small feature per pull request (PR). Split anything that can be used or reviewed on its own |
| 4. Verify | Run `/verify`: automated tests, a full game with one teacher and several players, and a look at phone and laptop screens |
| 5. PR | Only Martin opens and merges PRs. The agent gives the exact command, and Martin runs it with `!` |
| 6. Checks | GitHub Actions must pass before a merge |
| 7. Release | Collect several merged PRs into one build and deploy. Release a single PR only for an urgent fix |

**One topic per working session.** When a discussion with an AI agent drifts to another topic, the agent suggests a new session, records
decisions in `docs/`, and writes an opening message for it (`/handover`).

## Definition of done

A PR is ready when:

- [ ] It does one thing, and its backlog item is linked.
- [ ] `/verify` passed after the last code change, and the PR says what was tried and what was not. Changes to docs only can skip it.
- [ ] A bug fix has an automated test that fails without the fix.
- [ ] New behavior that someone may want to change is a setting, tested with a non-default value.
- [ ] `docs/`, [`README.md`](../README.md), [`BACKLOG.md`](BACKLOG.md), and [`CHANGELOG.md`](CHANGELOG.md) match the change.
- [ ] No keys, private addresses, or student data are included.

## Versions

- Versions follow [Semantic Versioning](https://semver.org). Before 1.0, a new phase raises the middle number (0.1 → 0.2) and fixes raise the last.
- Each PR adds its user-visible changes under "Unreleased" in the [changelog](CHANGELOG.md).
- A release moves them under a version number and date, and gets a matching git tag, such as `v0.2.0`.
