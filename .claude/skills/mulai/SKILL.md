---
name: mulai
description: Memulai atau melanjutkan pekerjaan Khuizzz di perangkat mana pun, dengan membaca keadaan terakhir dari GitHub lalu melaporkan apa yang berjalan, apa yang menunggu Martin, dan langkah berikutnya. Pakai di awal sesi, sesudah pindah antara tablet dan laptop, dan saat Martin berkata "mulai", "lanjut", "lanjutkan yang kemarin", "sampai mana", "apa berikutnya", atau "tampilkan backlog".
---

# Mulai: Khuizzz

GitHub adalah satu-satunya acuan. Jangan mengandalkan ingatan sesi lain. Skill ini hanya membaca dan menyegarkan; belum mengerjakan apa pun.

## 1. Segarkan

```bash
git fetch --prune && git status -sb
git log --branches --not --remotes --oneline   # belum terkirim ke GitHub
```

- Folder bersih dan sedang di `main`: `git pull --ff-only`.
- Ada perubahan yang belum di-commit atau commit yang belum terkirim: jangan ditimpa. Laporkan dulu.

## 2. Baca keadaan

```bash
gh pr list --json number,title,headRefName,statusCheckRollup
gh run list --limit 5                                    # "waiting" = menunggu persetujuan Martin
git branch -r --no-merged origin/main                    # pekerjaan yang belum digabung
git log -1 --format='%ar%n%B' origin/<cabang>            # catatan serah terima ada di pesan commit
```

Bila `gh` tidak tersedia di cloud, pakai alat GitHub yang ada atau hanya `git`, dan katakan apa yang tidak bisa dicek.
Lalu baca `docs/BACKLOG.md`.

## 3. Lapor

Paling banyak sekitar 10 baris di luar tabel, bahasa awam:

1. **Yang menunggu Martin:** persetujuan, PR yang tesnya hijau, uji coba. Sertakan tautannya.
2. **Yang sedang berjalan:** cabang dan langkah berikutnya.
3. **Saran berikutnya:** tabel backlog di bawah, lalu pilihan ganda dari baris teratasnya.

### Tabel backlog

Selalu tampilkan sesudah laporan, juga saat Martin hanya meminta backlog. Isinya pekerjaan di `docs/BACKLOG.md` yang belum selesai, diurutkan menurut
urutan kerja yang disarankan, bukan urutan di berkas:

| Urutan | Kode | Pekerjaan (kalimat awam) | Urgensi | Alasan urutan |
|---|---|---|---|---|

- **Urutan:** yang sedang berjalan atau menghambat pekerjaan lain dulu, lalu urgensi, lalu yang kecil. Urutan yang sudah ditetapkan Martin di
  backlog diikuti. Yang menunggu sesuatu ditaruh sesudah yang ditunggunya, dan alasannya menyebut apa yang ditunggu.
- **Kode:** persis seperti di backlog. Belum punya kode: tulis `–`, jangan mengarang, lalu tawarkan memberinya kode lewat PR berikutnya.
- **Urgensi:** Mendesak (P0), Tinggi (P1, High), Sedang (P2, Medium), atau Rendah (P3, Low). Tidak tertulis di backlog: perkirakan dan
  tandai `(perkiraan)`.
- Paling banyak 15 baris. Sisanya, termasuk ide yang belum disetujui, disebut jumlahnya. Backlog kosong: katakan saja kosong.

### Sesudah lapor

Pekerjaan yang sudah jelas dari pesan Martin langsung dilanjutkan tanpa bertanya lagi.
Jangan melanjutkan cabang yang mungkin masih dikerjakan di perangkat lain (commit terakhirnya baru saja) tanpa bertanya.
