# Gameplay

This describes the **default** behavior. Every number and most rules here are host settings, listed in
[09-configuration.md](09-configuration.md). Do not hard-code them.

## Flow of one game

1. The teacher opens a quiz on the laptop, checks the settings, and presses **Mulai**. The projector shows a 6-digit code and a QR code.
2. Students scan the QR code, enter a nickname, and wait in the lobby. The teacher can lock the lobby.
3. One unscored warm-up question introduces confidence betting. The teacher can skip it.
4. For each question: answer, choose confidence, see the result. If the class is split, discuss and vote again.
5. At the end: top three on the projector, a personal recap on each phone, and a report for the teacher.

## Confidence betting

After choosing an answer, the player chooses how sure they are. Choosing the confidence level locks the answer.

| Level (UI label) | Correct | Wrong | Best choice when the chance of being right is |
|---|---:|---:|---|
| Unsure (Ragu) | +400 | 0 | below 40% |
| Fairly sure (Cukup yakin) | +700 | −200 | 40% to 67% |
| Sure (Yakin) | +1000 | −800 | above 67% |

- These values make honesty the best strategy. A blind guess among four options (25%) does best with "Ragu".
- Time runs out after an answer is chosen but before a confidence level: count it as "Ragu".
- No answer: 0 points.
- Speed gives no points unless the host turns on a speed bonus. Total answer time only breaks ties.
- Totals may go negative. The projector shows only the top five, so nobody is embarrassed.

## Discuss and revote

1. The question closes. The correct answer and the answer distribution are **not** shown yet.
2. If 30–70% answered correctly, the **Diskusikan** button is highlighted. The teacher may use it at any other time too.
3. The projector shows "Kelas terbelah. Yakinkan teman di sebelahmu" with a countdown (default 2 minutes).
4. Players answer the same question again, including confidence.
5. The projector shows the distribution before and after. **Tampilkan hasil** then shows the correct answer.

When the countdown ends, the discussion does not close by itself: the teacher starts the revote. Each question allows one discussion,
and the warm-up has none.

Points for a revoted question follow the **quiz setting**:

| Setting | Calculation | Good for |
|---|---|---|
| `half_half` (default) | Half of round 1 points + half of round 2 points | Honest answers in both rounds |
| `last` | Round 2 only | Letting players change their minds freely |
| `first` | Round 1 only | Keeping the original answer as the score |
| `unscored` | No points in either round | Practice without pressure |

The active setting is shown on phones and the projector before the revote starts.

## Player-written bluffs

1. The projector shows a question without options. Each player writes one convincing false answer (default 45 seconds).
2. The server drops empty, duplicate, and profane answers.
3. Up to 4 bluffs are picked at random and mixed with the real answer.
4. Everyone guesses which one is real. Players cannot pick their own bluff.
5. The result shows the most deceptive bluff and its author.

| Event | Points |
|---|---:|
| Picking the real answer | +700 |
| Each player fooled by your bluff | +100, up to +500 |
| Writing an answer that is actually correct | +700; it is not shown as a bluff |

- Because all controls are on the projector, bluffs cannot be screened privately. The teacher can **hide** a bluff
  with one click and can see its author in the report.
- The teacher provides 3 backup distractors, used when there are too few bluffs or one is hidden.
- Bluffs that fool many players can be saved as distractors for multiple-choice questions.
- Bluff questions have no confidence step and no revote.
