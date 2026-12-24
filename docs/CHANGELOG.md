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
  opened and duplicated. A new quiz stays empty until the question editor (K-015) is built.
- A waiting room can be closed with "Tutup ruang".
- The first private release is live at `kuis.mctm.web.id` since 2026-12-24. Later ones are built and deployed automatically after Martin approves them (K-045 to K-047).

### Changed

- The product is now called Khuizzz, with a new logo, app icon, and tagline on the join page and the login page.
- The app has the Khuizzz colors, warm brown and orange instead of blue and gray, in light and dark mode (K-070).
- The join page opens with a desert at dusk, and the whole form fits on small phones (K-071).
- Answer letters are filled badges, the same on phones and the projector. The last five seconds of a countdown are highlighted in the accent
  color, because red now only means a wrong answer (K-072).
- The lobby, the leaderboard, and the final result have desert scenes (K-008). On the projector, the join code stands on a signboard and the top three
  stand on rocks. On phones, players wait at a campfire. Whoever is in first place wears the hat from the logo.

### Fixed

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
