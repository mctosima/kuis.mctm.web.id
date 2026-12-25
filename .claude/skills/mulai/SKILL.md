---
name: mulai
description: Memulai atau melanjutkan pekerjaan Khuizzz di perangkat mana pun, dengan membaca keadaan terakhir dari GitHub lalu melaporkan apa yang berjalan, apa yang menunggu Martin, dan langkah berikutnya. Pakai di awal sesi, sesudah pindah antara tablet dan laptop, dan saat Martin berkata "mulai", "lanjut", "lanjutkan yang kemarin", "sampai mana", atau "apa berikutnya".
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
Lalu baca bagian "Now" di `docs/BACKLOG.md`.

## 3. Lapor

Paling banyak sekitar 10 baris, bahasa awam:

1. **Yang menunggu Martin:** persetujuan, PR yang tesnya hijau, uji coba. Sertakan tautannya.
2. **Yang sedang berjalan:** cabang dan langkah berikutnya.
3. **Saran berikutnya** dari backlog, sebagai pilihan ganda.

Pekerjaan yang sudah jelas dari pesan Martin langsung dilanjutkan tanpa bertanya lagi, dengan menugaskannya ke subagen. Sesi utama hanya
mengatur jalannya: `docs/10-development.md`, bagian "Who does the work".
Jangan melanjutkan cabang yang mungkin masih dikerjakan di perangkat lain (commit terakhirnya baru saja) tanpa bertanya.
