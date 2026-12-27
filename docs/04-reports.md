# Teacher reports

The **misconception map** sorts questions by how urgently they need to be explained again:

| Answer group | Meaning | Suggested action |
|---|---|---|
| Correct and sure | Understood | Move on |
| Correct but unsure | Understood, not yet solid | Give another example |
| Wrong and unsure | Not learned yet | Teach it |
| **Wrong but sure** | **Misconception** | **Correct this first** |

The map comes with K-032, and the follow-up quiz with K-034. The [report](#the-report) with the results and the CSV export is built (K-033).

- The CSV export keeps the **number correct** separate from **game points**, so betting does not affect course grades.
- For revoted questions, round 1 and round 2 answers are recorded separately.
- Difficult questions (default: under 35% correct) are flagged. One click creates a follow-up quiz from them.
- Which confidence levels count as "sure", and which round counts for the number correct, are host settings.
- If confidence was off, the report falls back to percent correct per question.
- The settings used in the game are shown at the top of the report.
- The warm-up question is excluded from scores and reports.

## The report

At `/host?laporan`, "Laporan" in "Kuis saya", the teacher finds all finished games, also those whose quiz was deleted. The final screen of a game leads straight to its
report. Reports need a database: without one, as in development, the page says so.

- **Per question:** how many chose each option, how many did not answer, and the percent correct of those who answered, for both rounds after a revote. Options stand in the order
  that the projector showed. The image of a question shows too, and a click enlarges it.
- **Per player:** name, ID number when the game asked for one, number correct, unanswered questions, and the game points in a column of their own. Sorted by ID number, or else by name.
- **What counts:** every question whose result was shown, for all players alike. The warm-up, and questions that were skipped or never revealed, are left out, and the page says so. A player who
  joined late has not answered the earlier questions. A question with multiplier 0 gives no points, but does count for the number correct.
- **After a revote, `report.grade_round` decides** which round counts for the number correct: first, last (the default), or best. With "last", a player who did not answer again is not correct.
  It never changes points. A game keeps the choice that it was opened with, and older games use the default.
- **It opens with the questions, without names,** because the teacher may open it on the projector. Names, ID numbers, and results are one click away, and the page warns about them before that.
- **It hides the answers that the class was never meant to see.** For a question with `reveal.correct_answer` set to "never", "Per soal" leaves out the correct answer, the percent correct, and the
  color of the bar, until the teacher presses "Tampilkan jawaban benar". A reload hides them again. "Per peserta" and the CSV file do count these questions, behind the same warning as the names.
- **Just after the end, a report can still be saving.** Then the page says so instead of showing numbers without the last answers. After a minute the report opens anyway, and when answers or players may be missing, it
  [says that too](06-technical.md#reports).
- **Players are never merged:** two with the same number, or one person under two names, are separate rows. Removed players are gone, with their answers.

### CSV file

One row per player: name, ID number, number correct, number of questions, unanswered questions, game points, and "Benar", "Salah", or "Tidak menjawab" for each question, with a column per round
after a revote. `web/src/host/report/csv.ts` makes it in the browser from the report on the page.

| Choice | Why |
|---|---|
| Semicolons | Excel splits at the list separator of the computer, which is `;` with Indonesian settings. Google Sheets finds it by itself. Excel with English settings shows one column until the file is imported with "Data > From Text/CSV" |
| UTF-8 with a byte order mark | Otherwise Excel breaks letters with accents. A first line `sep=;` would switch this off, and would be a row in Google Sheets |
| `="00123"` for a typed text that has a digit, does not start with a letter, or is a word for true or false. Also for what the host calls the ID number, and for "Benar" and "Salah" | Keeps leading zeros, long numbers, and `1-2` as they are, and nothing in it can run as a formula. With Indonesian settings, LibreOffice turns a plain "Benar" into the logical value TRUE. A `'` or a tab in front would stay in the cell and break looking a number up in a class list. Excel allows 255 characters in such a text; the longest here has 40 |

Tried with LibreOffice, not yet with Excel or Google Sheets. Expected in Excel: opening the file works, and "Data > From Text/CSV" shows `="00123"` as text, because it does not run formulas. In LibreOffice, choose the semicolon and turn on "Evaluate formulas"; without that the cell shows `="00123"`, still as text. Another program
that does not know formulas shows that too. Saving the file again as CSV in a spreadsheet drops this protection.

## ID number

Without an ID number, nicknames are hard to match to a class list. Players can fill one in when they join (K-025):

- The host chooses off, optional, or required with `join.student_id`. It is separate from the name.
- The app calls it "Nomor ID", not NIM, because not every audience is a university. A hint below the field says what to enter, by default
  "Misalnya NIM atau nomor induk siswa". The host can change both, and can leave the hint empty.
- It is text, not a number, so leading zeros and letters are kept. It has at most 40 characters.
- **It appears only in the [report](#the-report),** beside the nickname and in the CSV file, and never on the projector or on other players' phones.
- **Two players may have the same number.** Refusing the second one would let anyone keep a classmate out by joining first with their number, and find out who
  is already in. So the report has to expect the same number twice, and a number that belongs to somebody else.
- A phone asks for it once, after the code and the name are accepted. Returning to a seat never asks again, and the phone does not remember the number.
  When the server refuses someone who typed it, for example because the room is locked, another name on that phone is asked again, unless only the name was the problem.
