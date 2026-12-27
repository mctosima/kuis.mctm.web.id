# Teacher reports

The **misconception map** sorts questions by how urgently they need to be explained again:

| Answer group | Meaning | Suggested action |
|---|---|---|
| Correct and sure | Understood | Move on |
| Correct but unsure | Understood, not yet solid | Give another example |
| Wrong and unsure | Not learned yet | Teach it |
| **Wrong but sure** | **Misconception** | **Correct this first** |

- The CSV export keeps the **number correct** separate from **game points**, so betting does not affect course grades.
- For revoted questions, round 1 and round 2 answers are recorded separately.
- Difficult questions (default: under 35% correct) are flagged. One click creates a follow-up quiz from them.
- Which confidence levels count as "sure", and which round counts for the number correct, are host settings.
- If confidence was off, the report falls back to percent correct per question.
- The settings used in the game are shown at the top of the report.
- The warm-up question is excluded from scores and reports.

## ID number

Without an ID number, nicknames are hard to match to a class list. Players can fill one in when they join (K-025):

- The host chooses off, optional, or required with `join.student_id`. It is separate from the name.
- The app calls it "Nomor ID", not NIM, because not every audience is a university. A hint below the field says what to enter, by default
  "Misalnya NIM atau nomor induk siswa". The host can change both, and can leave the hint empty.
- It is text, not a number, so leading zeros and letters are kept. It has at most 40 characters.
- **It must appear only in the report,** never on the projector or on other players' phones. The report does not exist yet: **until K-033 it is only stored,**
  no screen shows it, and the setting says so. The report must show it beside the nickname, and the CSV export must keep it as text.
- **Two players may have the same number.** Refusing the second one would let anyone keep a classmate out by joining first with their number, and find out who
  is already in. So the report has to expect the same number twice, and a number that belongs to somebody else.
- A phone asks for it once, after the code and the name are accepted. Returning to a seat never asks again, and the phone does not remember the number.
  When the server refuses someone who typed it, for example because the room is locked, another name on that phone is asked again, unless only the name was the problem.
