<div align="center">

<img src="docs/images/hero.webp" alt="Khuizzz on a projector, with the class result before and after a discussion, next to two phones showing the confidence bet and a player's score" width="100%">

# Khuizzz

**A live classroom quiz that rewards understanding, not speed.**

Students answer on their phones, bet on how sure they are, talk it over when the class is split,<br>and vote again. The teacher runs everything from the projector.

![Status](https://img.shields.io/badge/status-prototype-8a3f00?style=for-the-badge)

![React](https://img.shields.io/badge/React-19-2c1710?logo=react&logoColor=ffb35c)
![TypeScript](https://img.shields.io/badge/TypeScript-7-2c1710?logo=typescript&logoColor=ffb35c)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-2c1710?logo=tailwindcss&logoColor=ffb35c)
![Go](https://img.shields.io/badge/Go-1.26-2c1710?logo=go&logoColor=ffb35c)
![WebSocket](https://img.shields.io/badge/live-WebSocket-2c1710)

[How a round works](#how-a-round-works) · [Try it](#try-it) · [Roadmap](#roadmap) · [Design docs](docs/README.md)

</div>

> [!NOTE]
> **Khuizzz is an early prototype.** Teachers can write their own quizzes, or start from a copy of the sample.
> A first private release is live at `kuis.mctm.web.id`, where only the admin can open a game for now. It also runs on one laptop, with phones
> on the same Wi-Fi. The app itself is in Indonesian.

## Why another quiz app?

Many quiz games give the most points to the fastest thumb. Khuizzz asks a different question: *do you know it, and do you know
that you know it?*

- **Bet on your confidence.** A sure answer earns the most when it is right and costs the most when it is wrong.
  The points are balanced so that being honest is the best strategy.
- **Discuss, then vote again.** When 30–70% of the class is right, Khuizzz suggests a discussion before showing the answer.
- **See what was misunderstood.** Each player's recap starts with the answers they were sure about but got wrong.
- **Fits your class.** Betting, the warm-up, discussions, the leaderboard, and more can be turned off or changed for each quiz.
  The settings screen saves by itself, marks what differs from the defaults, and explains when a choice weakens the quiz.
  Presets set everything at once, and you can save your own, also as the start of every new quiz.
- **Write without losing anything.** The question editor works on a laptop and on a phone, saves by itself, says which questions are unfinished,
  and never overwrites what was changed in another window. A phone preview shows each question as players will see it, while you type.
- **A report after every game.** See how the class answered each question, before and after the discussion, and download each player's results as a CSV file. The number correct stays separate from the game points, so betting never affects a grade.
- **Math and code.** Write LaTeX between dollar signs and code between backticks, in questions, answers, and explanations. Broken LaTeX never breaks a question.
- **Images.** Add a photo or drawing to a question. Players see it only when the question opens, and can tap it to enlarge.
- **Let an AI write the first version.** Copy the prompt into any AI, paste its answer, and check each question before it joins the quiz. No API key or cost.
- **Speed earns nothing by default.** Time only breaks ties, unless the quiz turns on a speed bonus.

## How a round works

<img src="docs/images/round.webp" alt="Four phone screens: choosing an answer, betting on confidence, discussing with a neighbor, and seeing the result" width="100%">

| How sure? | Right | Wrong | Best choice when your chance of being right is |
|---|---:|---:|---|
| **Ragu** (unsure) | +400 | 0 | below 40% |
| **Cukup yakin** (fairly sure) | +700 | −200 | 40–67% |
| **Yakin** (sure) | +1000 | −800 | above 67% |

After a discussion, the first and second answers each count for half. All of these numbers are quiz settings, not fixed rules.

## On the projector

<table>
<tr>
<td width="33%"><img src="docs/images/host-lobby.webp" alt="Lobby with a QR code, a six-digit code and the names of the players"></td>
<td width="33%"><img src="docs/images/host-discussion.webp" alt="Discussion screen with a two-minute countdown"></td>
<td width="33%"><img src="docs/images/host-before-after.webp" alt="Answer distribution before and after the discussion, without the correct answer"></td>
</tr>
<tr>
<td align="center"><b>Join</b> by QR or code</td>
<td align="center"><b>Discuss</b> with a neighbor</td>
<td align="center"><b>Compare</b> before and after</td>
</tr>
</table>

Shortcuts: <kbd>Space</kbd> presses the main button, <kbd>D</kbd> starts a discussion, and <kbd>F</kbd> toggles full screen.

## Try it

You need [Go](https://go.dev/dl/) 1.26+ and [Node.js](https://nodejs.org/) 22+.

```bash
git clone https://github.com/mctosima/kuis.mctm.web.id.git
cd kuis.mctm.web.id/web && npm ci && npm run build
cd ../server && go run .
```

1. Open `http://localhost:3109/host` on the same computer, choose the sample quiz, and press **Buka ruang tunggu**.
2. Scan the QR code with phones on the same Wi-Fi.
3. Press **Mulai**.

On a Mac, you can double-click `start.command` instead of using the terminal. To use your own questions, press **Buat kuis**
in **Kuis saya**, or duplicate the sample quiz and press **Edit soal**. Without a database, your quizzes are gone when the server stops, and there are no reports. The sample itself is
[`server/sample-quiz.json`](server/sample-quiz.json); changes to that file apply to the next game.

## How it is built

```
phones ──┐                       ┌─ game rules, clock and scores
         ├── WebSocket ── Go ────┤
laptop ──┘                       └─ settings (defaults.json + quiz)
```

- **The server decides everything.** Time, score, and state live in Go; browsers only display them.
- **No peeking.** During a game, the correct answer is not sent to any browser before the reveal, so it cannot be found in the developer tools. Only the owner of a quiz can read its answers, to edit them.
- **Saved means saved.** With a database connected, a phone confirms an answer only after it is stored. Without one, games stay in memory.
- **Reconnects are safe.** A phone that drops or reloads returns to the same question with the same score.
- **Teachers log in with Google.** When the server has a Google client ID, only the admin and the accounts that they approved can open a game. Without one, only the computer that runs it can.
- **Restarts are safe too.** With a database connected, a game is paused when the server restarts, and the teacher continues it with one button.

| Folder | What is inside |
|---|---|
| [`server/`](server) | Go server: game state machine, scoring, settings, WebSocket, Google login, saving to Postgres |
| [`web/`](web) | React front end: `src/player` for phones, `src/host` for the teacher and the projector, `src/host/editor` for writing questions, `src/host/settings` for the quiz settings, `src/host/report` for the reports, `src/rich` for math (KaTeX) and code (Shiki) |
| [`supabase/`](supabase) | Database migrations |
| [`deploy/`](deploy) | Automatic releases after approval: [how they work](docs/06-technical.md#deployment) |
| [`docs/`](docs/README.md) | Design documents, from gameplay to every setting |

Run the tests with `go test ./...` in `server/` and `npm test` in `web/` (Node.js 22.18+), where `npm run build` also checks the types.

## Roadmap

- [x] **Prototype:** join, answer, bet, discuss, revote, results
- [x] **First private release:** database, Google login for hosts, and a site for the first tests
- [ ] **Quizzes and accounts:** own quizzes, question editor with a live phone preview, settings screen with presets, math and code, pasting questions from AI, images, and ID numbers when joining (done), betting with a balance
- [ ] **Bluffs:** players write false answers to fool each other, plus optional power-ups
- [ ] **Reports:** results per question and per player with a CSV file (done), misconception map, follow-up quizzes
- [ ] **Open to everyone:** other hosts can ask for access (done, but still turned off at the live site)

See the [backlog](docs/BACKLOG.md) for details, the [changelog](docs/CHANGELOG.md) for what is new, and the
[development rules](docs/10-development.md) for how changes are made.

## License

No license has been chosen yet, so all rights are reserved for now.
