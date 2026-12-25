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

Other phone screens: lobby, waiting for others, discussion, write a bluff, question result, final recap, server full, disconnected.

The question also appears on the phone, so students at the back can still read it.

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

The class sees everything on this screen. Never show the correct answer, the distribution, or a student ID here
before it is meant to be public.

## Management screens

| Screen (UI label) | Content |
|---|---|
| My quizzes (Kuis saya) | The teacher's start page: list, create, rename, duplicate, delete, and the sample quiz. Opening one shows its rules and "Buka ruang tunggu". Sharing by link comes with K-024 |
| Question editor (Editor soal) | Question list on the left, question in the middle, phone preview on the right: [decisions](#question-editor) |
| Paste from AI (Tempel dari AI) | Prompt to copy, paste box, parsed questions with their errors |
| Quiz settings (Pengaturan kuis) | Presets and common settings first, the rest under "Lanjutan" |
| Reports (Laporan) | Misconception map, results per question and per player, export |
| Profile (Profil) | Name, photo, game history, delete account |
| Admin (Admin, Martin only) | Host requests, host list, server and R2 usage |

### Question editor

Martin's decisions of 2026-12-25:

- **Look:** a signboard in the desert, with the question list as wooden signs that point at the open question. On phones the list and the question are two screens.
- **Saving is automatic,** without a save button. A small status always shows whether everything is saved, and deleting can be undone.
- **When the quiz was changed in another window,** the teacher can save their version as a new quiz or open the latest version. Nothing is overwritten.
- **Creating a quiz opens the editor** right away.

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
| Quiz settings / Advanced / Restore defaults | Pengaturan kuis / Lanjutan / Kembalikan ke bawaan |
| Lock lobby | Kunci ruang |
