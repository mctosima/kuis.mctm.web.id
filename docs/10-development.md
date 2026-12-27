# Development rules

Approved by Martin on 2026-12-24. They apply to everyone who changes this repo, including AI agents.

## Principles

1. **Adjustable by default.** Khuizzz is for teachers, lecturers, trainers, and instructors from many backgrounds. Do not assume one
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
| 3. Build | One small feature per pull request (PR). Split anything that can be used or reviewed on its own. See [Keeping it fast](#keeping-it-fast) |
| 4. Verify | Run `/verify`: the tests and browser scripts of what changed, and a look at phone and laptop screens. GitHub runs all of them |
| 5. PR | Only Martin opens and merges PRs. The agent gives the exact command, and Martin runs it with `!` |
| 6. Checks | GitHub Actions must pass before a merge. The `main` branch is protected, so GitHub enforces this |
| 7. Review | A reviewer other than the author checks the code before the merge. See [Code review](#code-review) |
| 8. Release | Collect several merged PRs into one build and deploy. Release a single PR only for an urgent fix |

**One topic per working session.** When a discussion with an AI agent drifts to another topic, the agent suggests a new session, records
decisions in `docs/`, and writes an opening message for it (`/handover`).

## Keeping it fast

Martin's rules since 2026-12-27. All tests before a merge, his approval before a release, and a test for every bug fix stay as they were.

- **Small fixes go together.** Three to five small known issues share one PR. A feature still gets its own.
- **Locally, run what the change touches.** GitHub runs every test before the merge, and a merge waits for it.
- **Changes to documents only skip the tests on GitHub** (`deploy/docs-only.sh` decides). For those, Martin runs one command that opens the PR
  and merges it as soon as the checks pass.
- **At most two pieces of work at the same time,** on all devices together. More of them only wait for each other and conflict.
- **Merge a large feature in steps, switched off,** and switch it on when it is complete.
- **The backlog is updated once for a group of PRs,** in the last one of the group or in a PR of its own, not in every PR.

## Who does the work

Martin's rule since 2026-12-27: the main session does the work itself, and decides on its own when a subagent helps. It replaces the rule of
2026-12-25 that subagents do all actual work. The [code review](#code-review) before a merge still needs a reviewer that did not write the code.

## Code review

Martin's rule since 2026-12-24: no code is merged without a completed review. Changes to docs only can skip it.

Since 2026-12-27 the depth follows the risk:

| Change | Review when Codex and Copilot cannot |
|---|---|
| **High risk:** login and accounts, who may see or save what, scoring and game rules, when answers are sent, the database, uploads, limits, workflows and releases | `/code-review high` |
| Everything else that is a feature or changes how something works | `/code-review high` |
| **Small and low risk:** texts, spacing, colors, or a small fix, and nothing from the first row | `/code-review low` |

When in doubt, it is high risk. A PR with several fixes gets the depth of its riskiest one.

1. After the PR is opened, read its reviews and comments. Codex or Copilot on GitHub is the first choice.
2. **When neither completes a review** (limit reached, failed, or no answer after 15 minutes), run a separate reviewer: `/code-review` on the whole
   PR, with the depth from the table. It runs apart from the session that wrote the code and reads the diff without the author's explanation.
3. Check whether each finding is real. Fix the real ones in the same PR, with a test where possible, and run `/verify` again. When a fix changes
   how something works, review that fix too.
4. Tell Martin which reviewer was used, what was found, and what was not fixed. Only then say that the PR can be merged. Martin still merges.

## Definition of done

A PR is ready when:

- [ ] It does one thing, or is one group of small fixes, and its backlog items are linked.
- [ ] `/verify` passed after the last code change, and the PR says what was tried and what was not. Changes to docs only can skip it.
- [ ] A code review was completed, and its real findings are fixed.
- [ ] A bug fix has an automated test that fails without the fix.
- [ ] New behavior that someone may want to change is a setting, tested with a non-default value.
- [ ] `docs/`, [`README.md`](../README.md), and [`CHANGELOG.md`](CHANGELOG.md) match the change, and so does [`BACKLOG.md`](BACKLOG.md) in the last PR of a group.
- [ ] No keys, private addresses, or student data are included.

## Switching between tablet and laptop

- GitHub is the only source of truth. Work that is not pushed does not move with Martin.
- Work on one branch in one place at a time.
- Before leaving, run `/handover`: it saves unfinished work to its branch with a note about what is next.
- After arriving, run `/mulai`: it reads GitHub and reports what is waiting, what is in progress, and what comes next.

| Tablet | Laptop |
|---|---|
| Design, features, docs, reviewing and merging PRs, approving migrations and releases | Tests with real phones, server and Cloudflare settings, anything with passwords |

## Working in the cloud

This repo can also be used from a Claude project or Claude Code on the web. Those sessions start from a fresh clone.

| Topic | On Martin's Mac | In the cloud |
|---|---|---|
| Skills | `.claude/skills/` | The same files, because they are in the repo |
| Rules | `CLAUDE.md` and Martin's personal rules | `CLAUDE.md` only, so every rule that matters must be in this repo |
| Private notes | `CLAUDE.local.md` | Not available. Ask Martin, and never guess or commit the values |
| Opening a PR | Martin runs the `!` command | The agent works on a branch, and Martin presses **Create PR** |
| Showing mockups, pages, and reports | On `localhost`, bound to `127.0.0.1` | As images (screenshot, PNG, JPEG) or a PDF. Never as an online artifact, in either place |
| Model and effort | `.claude/settings.json` sets `high` effort | Set the model to Opus and the effort to `high` once in the project settings, under Threads |
| Setup | Already installed | Run `npm ci` in `web/`; Go downloads its modules by itself |
| Testing on real phones | Same Wi-Fi | Not possible. Say so in the PR |

Hooks do not run in Claude projects, so do not depend on them.

| Skill | Use |
|---|---|
| `/mulai` | Start or continue on any device |
| `/verify` | Prove that a change works, always before a PR |
| `/kirim` | Take a change from commit to PR, merge, and release |
| `/handover` | Save the work to GitHub and move to another session or device |
| `baseline-ui`, `fixing-accessibility`, `fixing-motion-performance`, `fixing-metadata` | UI rules from [ibelick/skills](https://github.com/ibelick/skills) (MIT). This project's own design direction wins when they conflict |

## Versions

- Versions follow [Semantic Versioning](https://semver.org). Before 1.0, a new phase raises the middle number (0.1 → 0.2) and fixes raise the last.
- Each PR adds its user-visible changes under "Unreleased" in the [changelog](CHANGELOG.md).
- A release moves them under a version number and date, and gets a matching git tag, such as `v0.2.0`.
