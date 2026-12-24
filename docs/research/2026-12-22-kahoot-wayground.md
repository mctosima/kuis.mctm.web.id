# Kahoot and Wayground (Quizizz) review, 2026-12-22

Quizizz is now called Wayground. The Wayground facts come from its help pages, which were read directly. Kahoot's help
site blocks automated reading, so the Kahoot facts come from **search excerpts** of its official pages and may be incomplete.

## Workflow comparison

| Step | Kahoot | Wayground | Kuis |
|---|---|---|---|
| Start | Live, or assigned with a deadline [K6] | Live (teacher-led or student-paced), or homework [W1][W2] | Live, teacher-led only |
| Join | PIN; optional 2-step join, lobby lock [K1][K3] | Code, QR, link, LMS [W2] | Code or QR; lobby lock |
| Question display | Shared screen; can also show on player devices [K1] | Learner devices; projected in Paper Mode [W1] | Both by default |
| Pacing | Host, or autoplay [K1] | Teacher-led, or each student alone [W1] | Host, or auto-advance |
| Base scoring | Up to 1000, falls with response time [K2] | 600, plus up to 400 for speed in one timer mode [W3] | Confidence; speed bonus optional |
| Accuracy without speed | Accuracy experience [K4] | Timer off, Test mode [W1][W3] | Default |
| Second try | Not found | Redemption questions, mastery goal, reattempts [W3] | Discussion and revote |
| Identity | Player identifier, shown only in reports [K5] | Names, anonymized names [W3] | Nickname plus optional student ID, only in reports |
| Reports | Difficult questions (under 35% correct), players needing help, spreadsheet, follow-up quiz [K7] | Accuracy per question and student, separate from game score [W4] | Misconception map, number correct separate from points |

## What makes Kuis different

- **Confidence is not new in itself.** iClicker has confidence ratings [C1], QuizCon scores by confidence [C2], and Moodle offers
  certainty-based marking [C3]. None of the Kahoot or Wayground material reviewed mentions it.
- The same is true of revoting: it is a well-known teaching method, but no built-in revote was found in either product.
- The difference is the combination in one live game: confidence betting, discussion and revote, player-written bluffs, and a
  misconception map. Do not advertise any single part as a world first.

## Evidence behind the design

- **30–70% range:** Mazur's peer instruction uses discussion and a second vote when 30–70% answer correctly [E1].
- **Hide the first result:** students who saw the class bar graph were 30% more likely to switch from a less common to the most
  common answer [E2]. This is why `discussion.show_distribution` is off and warns when turned on.
- **Penalties for confident errors:** certainty-based marking uses 1/2/3 when correct and 0/−2/−6 when wrong, with
  break-even points at 67% and 80% [C3]. The Kuis default is milder (40% and 67%). The strict version is a preset.
- **Do not ask for confidence every time:** iClicker advises using it selectively to avoid fatigue [C1]. This is why it can be turned off per question.
- **Speed:** a review of 93 Kahoot studies found positive effects overall, and lists time pressure and speed-based scoring among
  the concerns [E3]. Speed bonus is therefore off by default but available.

## Changes made to the design

1. All gameplay rules became host settings, with presets ([09-configuration.md](../09-configuration.md)).
2. Added: lobby lock, generated nicknames, shuffling, auto-advance, leaderboard and reveal timing, unscored and double-point questions.
3. Reports now flag difficult questions and can create a follow-up quiz from them.

## Candidates for later

| Feature | Seen in | Note |
|---|---|---|
| Homework with a deadline | Both | Largest gap; needs per-player pacing, and discussion does not apply |
| Polls and multiple correct answers | Both | Small additions |
| Typed answers, ordering, slider | Both or Kahoot | Confidence works with all of them |
| Redemption questions | Wayground | Fits the postponed spaced review |
| Spreadsheet import | Kahoot | Useful for existing question banks |
| Team mode | Both | Already postponed |
| Extra time for specific students | Wayground | Accessibility |
| Power-ups, memes, themed worlds | Wayground, Kahoot | Not recommended; they distract from understanding. On 2026-12-24 power-ups [W5] were planned anyway, optional and off by default (K-027) |

## Sources

- [K1] Kahoot, Live game settings: https://support.kahoot.com/hc/en-us/articles/115016055107-Live-game-settings
- [K2] Kahoot, How points work: https://support.kahoot.com/hc/en-us/articles/115002303908-How-points-work
- [K3] Kahoot, 2-step join: https://support.kahoot.com/hc/en-us/articles/35342050693789-How-to-use-the-2-step-Join-option-to-secure-your-game
- [K4] Kahoot, Accuracy experience: https://support.kahoot.com/hc/en-us/articles/39818967108627-Accuracy-experience-How-to-host-a-kahoot
- [K5] Kahoot, Player identifier: https://support.kahoot.com/hc/en-us/articles/360036178314-Player-identifier
- [K6] Kahoot, Assign a kahoot: https://support.kahoot.com/hc/en-us/articles/360039411334-Host-How-to-assign-a-challenge
- [K7] Kahoot, Reports: https://kahoot.com/blog/2020/05/06/analytics-new-free-kahoot-reports-formative-assessment/
- [W1] Wayground, Live session modes: https://help.wayground.com/support/solutions/articles/158000404918-live-session-modes-on-wayground
- [W2] Wayground, Start or assign a session: https://help.wayground.com/support/solutions/articles/158000404066-assessment-start-a-live-session-or-assign-a-session-as-homework
- [W3] Wayground, Session settings: https://help.wayground.com/support/solutions/articles/158000404930-navigate-session-settings
- [W4] Wayground, Accuracy: https://help.wayground.com/support/solutions/articles/158000404051-understand-how-accuracy-is-measured-on-wayground
- [W5] Wayground, Power-ups: https://help.wayground.com/support/solutions/articles/158000404941-power-ups-their-types
- [C1] iClicker confidence ratings: https://community.macmillanlearning.com/t5/institutional-solutions-blog/gauge-your-students-confidence-in-iclicker-polling-responses/m-p/16312
- [C2] QuizCon, Columbia: https://ctl.columbia.edu/resources-and-technology/teaching-with-technology/quizcon
- [C3] Moodle, Certainty-based marking: https://docs.moodle.org/404/en/Using_certainty-based_marking
- [E1] Mazur, peer instruction slides: https://mazur.harvard.edu/sites/projects.iq.harvard.edu/files/mazur/files/talk_1487.pdf
- [E2] Perez et al., 2010: https://lifescied.org/doi/10.1187/cbe.09-11-0080
- [E3] Kahoot literature review, Computers & Education, 2020: https://research.gold.ac.uk/id/eprint/39435/1/1-s2.0-S0360131520300208-main.pdf
