# Changelog

User-visible changes, newest first. The format follows [Keep a Changelog](https://keepachangelog.com).

## Unreleased

### Added

- Quizzes, games, players, and answers are saved in a database when one is connected (K-010). A phone says "Jawaban terkunci" only after the answer
  is saved, and "Menyimpan…" until then.
- A saved game continues after a server restart (K-011). It is paused, everyone returns by themselves with their score, and the teacher presses Lanjutkan.
- Teachers log in with Google and can log out (K-012). For now only the admin can open a quiz. Without the Google settings, the teacher page still
  opens only on the computer that runs the server. Google's page is in Indonesian.
- A page explains which data is stored, who can see it, and how to have it deleted (K-042). It is linked from the join page and the login page.
- "Kuis saya": teachers create, rename, duplicate, and delete their own quizzes, and open a game from any of them (K-014). The sample quiz can be
  opened and duplicated.
- Teachers write their own questions in the app, on a laptop or a phone (K-074, K-075): multiple choice and true or false, with an explanation. Questions
  can be added, reordered, and deleted, and "Kembalikan" brings back what was deleted.
  - Everything is saved automatically, and a small status always shows whether it is. When a save fails, nothing typed is lost and the page says what to do.
  - An unfinished question can be saved. "Kuis saya" shows how many are unfinished, and the start page of the quiz says what is missing in each.
  - A phone preview shows the question as players will see it, while typing (K-076). On smaller screens "Lihat di HP" opens it.
  - When a quiz was changed in another window, teachers save their version as a new quiz or open the latest version. Nothing is overwritten.
- Every quiz has a settings screen, on a laptop or a phone (K-016): the settings that are changed most come first, and the rest is under "Lanjutan", with a search box.
  - Changes are saved automatically. A value that cannot be used stays on the screen with the reason, and the other changes are saved all the same.
  - Changed settings are marked with their default. One or all can go back with "Kembalikan ke bawaan", and "Urungkan" undoes that.
  - The screen shows when each confidence level pays best, and warns when a choice weakens the quiz. A warning never blocks anything.
  - The start page of a quiz says in one line what differs from the defaults.
- Presets fill in all settings of a quiz at once (K-017): Kelas, Ujian singkat, Santai, Balapan, and Keyakinan ketat. "Urungkan" brings the old settings back, and
  the teacher's own texts, such as the warm-up question and the name of the ID number, stay.
  - Teachers save the settings of a quiz as their own preset, and can rename, replace, and delete it. A quiz never changes with its preset.
  - One own preset can be marked "Pakai untuk kuis baru". New, empty quizzes then start with it.
  - After logging out, a settings page that is still open hides them, and the next teacher on the same laptop cannot see or change them there.
- Math and code in questions, options, and explanations (K-020): `$x^2$`, `$$…$$`, and Markdown backticks with colors for 21 programming languages. They show on phones,
  the projector, and in the editor's preview, and prices such as $5 stay text. The editor explains how to write them and says when a formula cannot be shown.
- A question can have one image, in the question editor (K-019b): choose a photo or drawing, or paste or drop it. The browser makes it small and removes hidden data, such as where a photo was taken.
  It can be replaced and removed, and the phone preview shows it. Images are on at the real site since 2026-12-31.
- Images show in the game (K-019c): on phones, on the projector, during the discussion, in the recap and the answer key, and in the report. On a phone, a tap opens the image as large as the screen, and
  two fingers enlarge it. An image that does not load is tried again and never blocks answering. Phones get an image only when its question opens, so nobody can look ahead.
- An image that no quiz and no game uses anymore is deleted after about a week (K-019d), and then no longer counts toward the limits. Images of games that were played stay, for their reports.
- "Tempel dari AI" in the question editor (K-018): copy a prompt for any AI, paste its answer, check every question, and add the good ones. Questions with a mistake say why and can be fixed
  there, formulas that lost their backslashes can be repaired, and an answer that was cut off keeps its complete questions. Nothing is saved before the teacher adds it.
- A quiz can ask players for an ID number, such as a NIM, separate from their name (K-025). The teacher chooses off, optional, or required in the settings, and can change what it is
  called and the hint below it. The number is not shown on the projector or on any phone. Only the teacher sees it, in the report.
- Every finished game has a report (K-033), in "Laporan" and from the final screen, also when its quiz was deleted. It needs a database.
  - Per question: how many chose each option, before and after the discussion, and how many did not answer.
  - Per player: the ID number, the number correct, and the game points, which stay separate. A setting decides which round counts after a revote.
  - "Unduh CSV" saves the results for a spreadsheet. ID numbers keep their leading zeros, and nothing that a player typed can run as a formula.
  - A report opens without names, because it may be opened on the projector. It also hides correct answers that the quiz never shows to the class, until the teacher asks for them.
  - Just after a game, the report waits until all answers are saved. When some may be missing, it says so.
- An account can ask to host, with a name and an institution, and the admin approves or refuses it on the new Admin page (K-013). It is at the real site since 2026-12-31, and off until the admin turns it on there.
  - The admin gets an email for each request, and the account gets one when it is approved. After a refusal it can ask again after 7 days.
  - The admin can take access away. A running game can still be finished, and quizzes and reports are kept.
- A waiting room can be closed with "Tutup ruang".
- The server refuses floods of connections, wrong codes, and login requests from one address (K-052). A class that shares one Wi-Fi stays far below the limits,
  and another website that somebody there has open cannot use them up.
- The first private release is live at `kuis.mctm.web.id` since 2026-12-24. Later ones are built and deployed automatically after Martin approves them (K-045 to K-047).

### Changed

- When the questions of a quiz are very long together, the recap on phones shows only the start of the long ones, so it still
  arrives quickly. In other quizzes every question is complete (K-077).
- The product is now called Khuizzz, with a new logo, app icon, and tagline on the join page and the login page.
- The app has the Khuizzz colors, warm brown and orange instead of blue and gray, in light and dark mode (K-070).
- The join page opens with a desert at dusk, and the whole form fits on small phones (K-071).
- Answer letters are filled badges, the same on phones and the projector. The last five seconds of a countdown are highlighted in the accent
  color, because red now only means a wrong answer (K-072).
- The lobby, the leaderboard, and the final result have desert scenes (K-008). On the projector, the join code stands on a signboard and the top three
  stand on rocks. On phones, players wait at a campfire. Whoever is in first place wears the hat from the logo.

### Fixed

- "Simpan sebagai kuis baru" in the question editor takes the settings of the quiz along, as "Duplikat" does (K-016).
- On phones, an answer with a very long word no longer makes its tile wider than the screen (K-081).
- Many large quizzes that are saved at the same moment no longer use up the server's memory; some saves wait a moment instead. A save that arrives
  slowly is tried again, and no longer stops the automatic saving (K-078).
- In the question editor, an answer with a very long word no longer runs off the signboard (K-076).
- On a busy device, going straight to the next field after switching a setting or adding an answer no longer moves the cursor back, which put the text in the
  wrong field (K-016).
- On phones, the buttons of the teacher's pages outside a running game are big enough for a finger (K-075).
- "Kuis saya" can be opened in a second window without taking over the game on the projector. It then offers "Lanjutkan kuis yang berjalan" (K-075).
- Opening a quiz from that list in a second window does not take the running game over either (K-079). The start page of the quiz opens and offers
  "Lanjutkan kuis yang berjalan". Only that button, or "Lanjutkan di sini" in the window that lost the game, moves a game to another window.
  The browser's back button does not, and a game that is finished or closed is no longer offered. With two running games, the one chosen last stays
  on offer, also when the window of the other one is reloaded.
- On phones, the teacher's control bar in a running game has several rows, so every button is inside the screen and big enough for a finger (K-080).
  The page can no longer be moved sideways.
- After logging out, the browser's back button no longer shows the page that was open before. When the login cannot be checked, the page stays hidden and
  says what to do, and unsaved text is kept until the same teacher is back (K-075).
- After logging out, a running game or its final screen closes in every window of that browser, and the next teacher on the same laptop cannot continue
  it. The teacher who opened it can, after logging in again. A failed login, or "Keluar" without internet, does not disturb the game (K-085).
- After logging out in one window, the other open windows no longer show quizzes, questions, answers, or settings. The same teacher finds everything as it was after logging in again,
  also unsaved text, and another teacher finds nothing of it (K-091).
- When one of two running games is over, the start page offers the other one, also when its window was closed (part of K-082).
- A teacher who sends many large quizzes at once no longer makes all other teachers wait (K-084).
- A quiz file with a text that is too long is refused by the server too, not only by the start page (K-075).
- In a release, the waiting room no longer asks for the same Wi-Fi, and a lost connection no longer mentions the Terminal window (K-040).
- Closing a dialog returns keyboard focus to the button that opened it (K-014).
- When the question is hidden on phones, the answer letters are large again (K-072).

## 0.1.0 (prototype, not deployed)

### Added

- Join a live quiz from a phone with a QR code or a six-digit code.
- Multiple-choice and true/false questions, with a countdown and an unscored warm-up.
- Confidence betting with three levels.
- Discussion, second vote, and the class results before and after.
- Leaderboard, final top three, and a personal recap on each phone.
- Rejoining after a reload or lost connection, with the same score.
- Settings for scoring, time, discussion, display, and joining, read from the quiz file.

### Changed

- The product is now called Kuis; it was Geims during design.
