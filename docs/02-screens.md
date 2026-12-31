# Screens and look

## Priorities

Set by Martin on 2026-12-24. When two conflict, the higher one wins.

1. **Easy to use.** A first-time player or teacher knows what to do without instructions.
2. **Phones feel like an app.** The mobile design looks like a native app, not a web page, and is easy to use with one thumb.
3. **Fun and fancy, in a Texas cowboy desert style.** The theme never makes a screen harder to read, slower, or harder to navigate.
   (Amended by Martin the same day; it was "clean looks".)

The colors, logo, and desert scenes come from the [Khuizzz brand](11-brand.md).
They never replace the [visual rules](#visual-rules) about accessibility, solid question backgrounds, or not imitating Kahoot.

## Player phone

```
 JOIN                   ANSWER                 CONFIDENCE
+------------------+   +------------------+   +------------------+
|     Khuizzz      |   | Soal 3/10    0:12|   | Jawabanmu: B     |
|                  |   |                  |   | O(n log n)       |
|  Kode            |   | Rata-rata waktu  |   |                  |
|  [ 482 915     ] |   | quicksort?       |   | Seberapa yakin?  |
|  Nama panggilan  |   |                  |   |                  |
|  [ Rani        ] |   | [A] O(n^2)       |   | [Ragu    +400/0] |
|                  |   | [B] O(n log n)   |   | [Cukup+700/-200] |
|  [    Masuk    ] |   | [C] O(log n)     |   | [Yakin+1000/-800]|
|  Masuk + Google  |   | [D] O(n)         |   |                  |
+------------------+   +------------------+   +------------------+
```

When the quiz asks for an [ID number](04-reports.md#id-number), a second step follows the code and the name: one field with the host's label and hint, and "Ubah" to go
back. It says that the number is not shown on the projector or other phones. The phone learns about it only then, because before that it knows no quiz.

Other phone screens: lobby, waiting for others, discussion, write a bluff, question result, final recap, server full, disconnected.

The question also appears on the phone, so students at the back can still read it.

**The image of a question** stands below its text, in a space of fixed height, so nothing moves when it arrives. It also shows during the discussion and in the recap.

- A tap opens it as large as the screen, still with the clock. Another tap or two fingers enlarge it further, and one finger moves it. "Tutup", Escape, or the back gesture of Android closes it,
  and so does the end of the question. When the game closes it, taps on the answers do not count for a moment (0.6 seconds), so a tap meant for the image never answers.
  A lost connection is announced there too. The magnifier stands beside the image, because it could cover what the question is about.
- An image that does not load is tried three more times by itself, and then a button offers to try again. Answering never waits for it.
- When a quiz shows its questions only on the class screen (`question_on_phone`), the phone gets the image only in the recap.
- Images have a white background, also in dark mode, because drawings with transparent parts are often black.

## Laptop and projector

```
+----------------------------------------------------------------+
|  Soal 3 dari 10                     28/40 menjawab        0:12 |
|                                                                |
|        Berapa kompleksitas waktu rata-rata quicksort?          |
|                                                                |
|     [A]  O(n^2)                    [B]  O(n log n)             |
|     [C]  O(log n)                  [D]  O(n)                   |
|                                                                |
|         ( Tutup soal )   ( +15 detik )   ( Peserta )           |
+----------------------------------------------------------------+
```

Keyboard shortcuts: Space presses the main (filled) button, D starts a discussion, F toggles full screen. When the class is split,
the main button is **Diskusikan**.

On screens narrower than 768 px the control bar has several rows, with the main button in the last one. The clock and the warm-up guide move
below the text beside them, because a page that is wider than the phone pushes the bar out of sight.

An image stands to the left of the options. With the leaderboard, and in a discussion with more than four options, it goes next to the question instead, so the options keep the full width. Beside an
image, many or long options are set smaller. On a small projector (1280 x 720), options of about 100 characters, or a very long question with long or many options, can still reach below the control bar, as they do
without an image, and then the teacher scrolls. The final answer key shows the images too.

The class sees everything on this screen. Never show the correct answer, the distribution, or a student ID here
before it is meant to be public.

## Management screens

| Screen (UI label) | Content |
|---|---|
| My quizzes (Kuis saya) | The teacher's start page: list, create, edit, rename, duplicate, delete, and the sample quiz, which can only be opened and duplicated. Opening one shows its rules and "Buka ruang tunggu", or what is missing in each unfinished question. Sharing by link comes with K-024 |
| Question editor (Editor soal) | Question list on the left, question in the middle, phone preview on the right: [decisions](#question-editor) |
| Paste from AI (Tempel dari AI) | A window of the question editor: prompt to copy, paste box, then the questions with their errors: [how it works](#paste-from-ai) |
| Quiz settings (Pengaturan kuis) | Common settings first, the rest under "Lanjutan": [how it works](#quiz-settings). [Presets](#presets) are at the top |
| Reports (Laporan) | List of finished games, then results per question and per player, and a CSV file: [how it works](#reports). The misconception map comes with K-032 |
| Profile (Profil) | Name, photo, game history, delete account |
| Request to host (Ajukan jadi host) | What an account sees that may not host: [how it works](#request-to-host-and-admin) |
| Admin (Admin, Martin only) | Host requests, the list of hosts, and the switch for requests: [how it works](#request-to-host-and-admin). Server and R2 usage come with K-102 |

### Question editor

Martin's decisions of 2026-12-25:

- **Look:** a signboard in the desert, with the question list as wooden signs that point at the open question. On phones the list and the question are two screens.
- **Saving is automatic,** without a save button. A small status always shows whether everything is saved, and deleting can be undone.
- **When the quiz was changed in another window,** the teacher can save their version as a new quiz or open the latest version. Nothing is overwritten.
- **Creating a quiz opens the editor** right away.

How it works, at `/host?edit=12`:

- **When it saves:** 2 seconds after typing stops or when a field is left, with at least 5 seconds between two saves, and at the latest after 15 seconds of
  typing. Leaving the page or switching to another app saves at once.
- **When saving fails,** the page says why and keeps everything that was typed. No answer from the server: it tries again by itself. An expired login: log in in
  another tab, then continue. A deleted quiz: save as a new one. Too long or too large: it saves again after the text is shortened.
- **An unfinished question is marked, not refused.** A new question is marked only after it is left, and is not saved while it is completely empty.
- **A question with a type or a rule that the server does not accept** is marked too. The teacher chooses another type, or removes the rule with "Lepas aturan ini".
- **Reordering** works with "Naik" and "Turun" or by dragging. On a phone, the back button returns from the question to the list.
- **"Cara menulis rumus dan kode"** under the question opens short examples of [math and code](03-quizzes-and-questions.md#math-and-code). A formula that cannot
  be shown gets a note at its field, which blocks nothing.
- **An image** is added below the question with "Tambah gambar", or by pasting or dropping it on the question. "Ganti" and "Hapus" stand below it, and "Kembalikan" undoes both. While images are
  off on the server, there is no such button.
  - While it is uploaded, the teacher can go on with this or another question. The status says "Mengunggah…", and leaving the page warns.
  - "Simpan sebagai kuis baru" keeps the images. When another account is logged in and the browser did not tell the page, everything except the images goes along, and the page says how many are missing (K-093).
  - When it fails, the question says why and what to do, and offers "Coba lagi" when that can help. The list and the status show it too, so it is noticed from another question.
  - An image that was refused because the login had ended is sent again by itself once the same teacher is logged in again.
- **The phone preview shows the open question as players see it,** while typing. It stands beside the question in windows of 1280 px and wider. In smaller ones
  "Lihat di HP" opens it, on a phone over the whole screen.
  - It is made of the same parts as the player's screen (`web/src/player/Question.tsx`), at a width of 360 px and as a whole made smaller, so lines break where they do on
    a phone of that width.
  - The time limit, the multiplier, and whether the text is on phones at all come from the rules of the quiz, unless the question has its own. The clock stands still.
  - Settings that were changed on their own page or in another tab are read again when the editor comes back into view.
  - It is only to look at, and shows neither the correct answer nor the explanation, because players do not see them while they answer. An empty field has a placeholder.
  - Options stand in the order in which they were written, also when the quiz shuffles them. A setting with a value that cannot be used counts as its default there.
- The editor keeps the normal text size, because nobody projects it.
- **A running game belongs to the window that the server accepted last.** That window goes straight back into it after a reload, the back button, a lost
  connection, or a server restart. In any other window, "Kuis saya" (`/host`, `/host?daftar`) and the start page of a quiz (`/host?kuis=12`) only offer
  "Lanjutkan kuis yang berjalan". That link (`/host?lanjut`) takes the game over. A window that lost its game says so, also after a reload or the back button,
  and offers "Lanjutkan di sini". The server numbers the windows, so a window that was frozen in the background cannot claim the game late:
  [messages](06-technical.md#game-states).
- **With two running games, the one that the teacher chose last is offered.** Reloading the window of the other one does not change that. When the offered game is
  over, the start page offers the other one, also when its window is closed. A browser remembers its last 5 games.
- **Only a game that can go on is offered.** A finished game is not, and the start page asks the server about any other. Without an answer in 4 seconds it
  offers the game anyway, so a bad connection never keeps a teacher out of a class. Until then the start page is shown without its buttons, and keeps their place.
- **A running game is only for the teacher who opened it.** After "Keluar", every window of that login with a game shows the login page, also after a reload or the back
  button. The next teacher on the same laptop is not offered the game. The first one is, after logging in again, also when
  the next teacher opened a game in the meantime: [login](06-technical.md#login). A login that is refused, or "Keluar" without internet, leaves the game on the screen.
  A final screen that was lost because the login expired comes back when its teacher logs in again, in the same window or another one, also after another teacher was logged in meanwhile, unless that window has had another game since.
- **"Keluar" in one window also hides the others at once:** "Kuis saya", the start page, the settings, and the question editor. They come back by themselves, with unsaved text and
  open dialogs, when the same teacher logs in again. For another teacher they start afresh.
- **"Keluar" without an answer** hides the page in the window where it was pressed too, because it may have worked. That window then ends at the login page, or shows the page again and says that the
  server did not answer.
- **After the browser's back button, and after a login or logout in another window,** the page stays hidden until the server says that the same teacher is logged in. Without an answer in 8 seconds it offers
  "Coba lagi", and after logging out it asks to log in again in another tab. Unsaved text is kept meanwhile, unless another teacher logs in.

### Paste from AI

"Tempel dari AI" stands below "Tambah soal", and beside "Tulis soal pertama" in an empty quiz. It opens a window over the whole page, plain, without the desert.
The format and what is accepted: [paste from AI](03-quizzes-and-questions.md#paste-from-ai).

- **Three steps:** copy the prompt, paste the answer, and check the questions. When the browser refuses to copy, the prompt is shown and selected.
- **The review shows each question with its formulas, code, correct answer, and explanation.** The teacher can leave a question out, or change it with the form of the editor. The button says how many
  it adds, and the line beside it why others are not included. When they do not all fit in the quiz, it says how many have to go first.
- **A next answer joins the questions that are there.** Corrected questions replace their old versions, except those that the teacher changed; a notice counts both. After an answer that was cut off or partly unreadable, the page says what to ask the AI and which buttons to press.
- **The questions are added at the end** and saved like anything else in the editor. Those that still need work stay in the window. A full quiz has no "Tempel dari AI" button, except while
  questions wait there.
- **Closing it loses nothing,** also with Escape or the back button, as long as the editor is open. Leaving the editor warns while questions wait there, also when the window is closed.
  After a reload the window opens again, but empty. Questions that were left out do not count. The quiz itself is saved, so the button is "Keluar saja". When nothing waits, nothing asks.
- **When a save, or the check after the browser's back button, finds that the login has ended,** the window is taken off the page. The same teacher finds it as it was, and another teacher
  finds nothing of it. "Keluar" in another window does this at once.

### Quiz settings

At `/host?atur=12`, for the owner of the quiz. It is linked from the start page of the quiz, "Kuis saya", and the question editor.

- **Look:** the same signboard in the desert as the question editor, with the normal text size. On phones it is a sheet below the title.
- **Five settings are always in view:** confidence, time limit, revote scoring, leaderboard, and the ID number. "Lanjutan" holds the rest, and says how many of them are changed or
  need a look. The search box also finds the names of choices and groups.
- **The line at the top names the active [preset](#presets),** or says that the settings are the host's own mix.
- **Changed settings are marked with a word,** their default, and "Kembalikan". "Kembalikan ke bawaan" resets everything. "Urungkan" brings the old values back, but
  not over something that was changed since.
- **Saving works as in the [question editor](#question-editor),** with the same messages when it fails. A conflict is only about settings: writing questions in another window is
  none. "Simpan sebagai kuis baru" makes a copy with the same questions and the settings on the page; when the quiz was deleted, its questions are gone and the page says so.
- **A value that cannot be used** stays in its field with the reason, and the quiz keeps the last value that was saved. The other changes are saved. The status counts what
  is not saved and leads to it, and leaving the page warns.
- **A setting that does nothing now,** such as the points without confidence while confidence is on, says which setting is in the way instead of showing a control.
- **Warnings** stand below the setting with a triangle, and never block. The ranges of the confidence levels come from the server after each save.
- It never joins or takes over a running game, and a running game keeps the settings it started with. The link to the start page of the quiz
  does not take it over either: that page only offers "Lanjutkan kuis yang berjalan", as it does from "Kuis saya".

### Presets

"Pilih preset" at the top of the settings opens a dialog, on phones a sheet from the bottom edge. What a preset does is in [09-configuration.md](09-configuration.md#presets).

- **Three parts:** the built-in presets with one line about each, "Preset saya", and a form that saves the settings on the page as a new preset.
- **"Pakai" closes the dialog,** and "Urungkan" brings every changed setting back. The active preset says "Sedang dipakai" instead.
- **"Atur" beside an own preset** holds the rest: "Pakai untuk kuis baru", "Ganti isinya", "Ganti nama", and "Hapus". Replacing and deleting ask first.
- **While the page has values that cannot be used,** saving or replacing a preset says to fix those first, and leads to them.
- **Errors stand beside what they are about,** and nothing typed is lost, also when the dialog is closed. Saving again after a lost answer makes no second preset.
- **A change goes on after the dialog is closed.** When it fails, the page says so below that line, and so does the dialog. No other change starts until there is an answer.
- **"Ganti isinya" is also offered for the active preset** when the quiz has the host's own words, such as a discussion prompt, and the preset does not have the same ones.
- **Escape while typing a new name** cancels only that.
- **After a login or logout in another window** of the same browser, the whole page is [hidden](#question-editor), and the presets are taken out of it. For the same teacher they come back, with what was typed.
  When the browser does not tell the page, the server still refuses the presets of another teacher. Then the line at the top says why they are hidden, the notice with "Urungkan"
  does not name the preset, and the link there leads to "Kuis saya", where the other teacher can log out.
- When the presets cannot be loaded, the line at the top says so and the settings still work.

### Reports

At `/host?laporan`, and `/host?laporan=12` for one game. What it counts is in [04-reports.md](04-reports.md#the-report).

- **Look:** plain, like "Kuis saya", with the normal text size. The bars are those of the projector's result, with letters and a word for the correct answer, so never color alone.
  They always show a part of the whole class, so that questions can be compared.
- **"Buka laporan" on the final screen opens a new tab,** so the final screen stays. That screen is on the projector, so a report always opens with "Per soal", without names, also after a reload.
- **Correct answers that the class never saw** (`reveal.correct_answer` is "never") are hidden there too, with the percentage and the green bar. One button above the questions,
  "Tampilkan jawaban benar", shows them all, and becomes "Sembunyikan jawaban benar". The bars and the number of answers always show.
- **"Coba lagi" repeats what failed:** loading the report, the list, or its next page. A game that is still being saved is in the list, and its report asks to try again in a moment.
- A report that may miss answers says so above everything else, so before the results and "Unduh CSV".
- **The warning about personal data stands above both views,** so the teacher reads it before choosing "Per peserta" or "Unduh CSV".
- On phones the ID number stands below the name instead of in its own column.
- The list shows 50 games at a time. "Tampilkan yang lebih lama" adds the next ones.

### Request to host and Admin

Built with Apple's guidelines (Martin's choice of 2026-12-31) and the colors above. The rules for people are in [05-player-and-host-rules.md](05-player-and-host-rules.md#asking-to-host).

- **The form takes the place of "Akun ini belum bisa membuka kuis"** after logging in, so there is nothing to look for. It has two fields, name and institution, and says who receives them.
- **One page shows where a request stands:** waiting, with "Periksa lagi", refused, or access taken away, with the time from which the account can ask again.
- **A teacher who lost access** still finds "Lanjutkan kuis yang berjalan" there while a game runs.
- **The Admin page is at `/admin`,** linked from "Kuis saya" of the admin and from the mail about a request. Requests that wait come first, then the switch, the hosts, and the accounts that were refused or lost access.
- **Only taking access away asks first,** because it hits a teacher who may be preparing a class. A refusal can be undone with "Setujui" in the last list.
- **A page that is out of date** does not decide anything: it shows the new list and asks the admin to look again.
- Without mail on the server, the page says so, and after an approval it asks the admin to tell the person.

## Visual rules

- Base components come from **Konsta UI** (MIT). Laptop screens are custom-built with the same colors and spacing.
- Glass effects are only for bars and floating buttons. Questions and answers always have a solid background.
- Use the system font on Apple devices and Inter elsewhere. Do not serve SF Pro as a web font. Icons come from Lucide, not SF Symbols.
- Full glass refraction is a Chromium-only enhancement; other browsers get a plain blur.
- Answer options are identified by letter, never by color alone. Respect reduced transparency and reduced motion.
- Do not imitate Kahoot's colors, four shapes, purple, or music.
- Short sound effects play on the laptop only and can be turned off. Phones are silent.
- Before building any screen, read the installed UI skills and Apple's guidelines, and list the rules being followed.

## Indonesian UI labels

| Concept | Label |
|---|---|
| Start / Next / Resume | Mulai / Lanjut / Lanjutkan |
| Close question / Add 15 seconds | Tutup soal / +15 detik |
| Discuss / Vote again / Show result | Diskusikan / Jawab ulang / Tampilkan hasil |
| Players / Remove / Hide | Peserta / Keluarkan / Sembunyikan |
| Join / Code / Nickname / ID number | Masuk / Kode / Nama panggilan / Nomor ID |
| Warm-up / Bluff / Lobby | Pemanasan / Jebakan / Ruang tunggu |
| Class is split | Kelas terbelah. Yakinkan teman di sebelahmu |
| Server full | Server sedang penuh |
| Request to host | Ajukan jadi host |
| Quiz settings / Advanced / Restore defaults / Undo that | Pengaturan kuis / Lanjutan / Kembalikan ke bawaan / Urungkan |
| Preset / Use / Manage / Use for new quizzes | Preset / Pakai / Atur / Pakai untuk kuis baru |
| Lock lobby | Kunci ruang |
| Reports / Per question / Per player | Laporan / Per soal / Per peserta |
| Number correct / Game points / Download CSV | Jumlah benar / Poin permainan / Unduh CSV |
