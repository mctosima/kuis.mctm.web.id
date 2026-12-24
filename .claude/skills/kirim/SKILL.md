---
name: kirim
description: Mengantar perubahan Khuizzz dari commit sampai benar-benar tayang, lalu menutup sesi tanpa sisa. Pakai saat Martin berkata "commit", "push", "PR", "merge", "deploy", "rilis", "tayangkan", "kirim", "ship", atau bertanya "sudah di-commit, merge, dan deploy?", "ada yang belum beres?", "saya mau tutup sesi".
---

# Kirim: Khuizzz

## 1. Izin mengikuti kata Martin

| Martin berkata | Yang boleh dilakukan |
|---|---|
| "commit" | Commit di cabang sendiri, bukan di `main`, jangan push |
| "commit push" | Commit dan push cabang itu. Belum ada yang tayang di tahap ini |
| "deploy", "tayangkan" | Lihat bagian 3: belum ada tempat tayangnya |
| "PR" | Satu cabang per fitur kecil, jalankan `verify`, tulis teks PR di `.git/pr/<cabang>.md`, lalu beri Martin satu perintah `!` untuk push dan membuka PR. **Jangan menjalankan `gh pr create` atau `gh pr merge` sendiri** |
| "merge" | Pastikan CI lolos dan pemeriksaan kode selesai (bagian 2a), lalu beri Martin perintah `!` untuk merge, dengan `--merge` |

Ada beberapa PR yang siap: gabungkan langkahnya dalam satu skrip di `.git/pr/` supaya Martin cukup menjalankan satu perintah `!`. Skrip itu
hanya boleh menggabungkan PR yang CI-nya lolos, dan berhenti bila ada yang gagal. GitHub menghapus cabangnya sendiri sesudah merge.

Di cloud (Claude project atau web), siapkan cabangnya dan tulis teks PR di jawaban; Martin menekan **Create PR** dan merge di GitHub.

Kata "lanjut", "oke", "bagus", atau CI yang hijau bukan perintah merge atau deploy. Ragu: tanya lewat AskUserQuestion.

## 2. Sebelum commit

1. Jalankan skill `verify` untuk perubahan kode atau tampilan, kecuali Martin meminta dilewati.
2. `git status` dan `git diff`: stage hanya berkas milik tugas ini. Perubahan sesi lain dibiarkan dan disebut di laporan.
3. Pastikan tidak ada kunci, `.env`, atau data mahasiswa.
4. Pesan commit berbahasa Inggris. Perbarui `docs/` bila keputusan berubah.

## 2a. Pemeriksaan kode sebelum merge

Wajib untuk setiap PR yang mengubah kode. Aturan lengkap: `docs/10-development.md`, bagian "Code review".

1. Baca ulasan dan komentar di PR. Codex atau Copilot selesai memeriksa: tangani temuannya.
2. Keduanya gagal, kena limit, atau tidak menjawab dalam 15 menit: jalankan skill `code-review` dengan argumen `high origin/main...HEAD`.
3. Buktikan tiap temuan, perbaiki yang benar di PR yang sama, jalankan `verify` lagi, dan periksa ulang perbaikan yang mengubah cara kerja.
4. Lapor ke Martin: siapa yang memeriksa, temuannya, dan yang sengaja tidak diperbaiki. Baru sesudah itu katakan PR boleh di-merge.

## 3. Kirim

1. Cek `README.md` dan tangkapan layarnya, `docs/BACKLOG.md`, dan `docs/CHANGELOG.md`, lalu commit di cabang untuk repo **publik** `mctosima/kuis.mctm.web.id`. Catatan pribadi hanya di `CLAUDE.local.md`.
2. **Belum ada deploy** (tahap purwarupa). Nanti kumpulkan beberapa PR untuk satu build dan deploy, kecuali perbaikan mendesak. Saat Martin meminta: ikuti `docs/07-phases.md` dan catatan deploy di `CLAUDE.local.md` (hanya ada di laptop Martin). Jelaskan rencananya dan tunggu persetujuan sebelum menyentuh VM atau Cloudflare. Sesudah tayang, lengkapi bagian 3 dan 4 skill ini.

## 4. Buktikan sudah tayang

- Belum berlaku. Laporkan "berjalan di localhost, belum tayang".

Jangan menulis "sudah tayang" hanya karena perintah deploy selesai. Yang dihitung adalah perubahannya terlihat di alamat asli.

## 5. Tutup sesi

Cek semuanya, jangan mengandalkan ingatan:

```bash
git status -sb && git log --branches --not --remotes --oneline   # belum di-commit / belum di-push
gh pr list --state open                                          # PR menggantung
git worktree list                                                # folder kerja sisa
```

- Hapus worktree dan cabang hanya bila PR-nya sudah merge, foldernya bersih, dan dibuat sesi ini. Milik sesi lain: laporkan
  dulu isinya, jangan dihapus. Jangan memakai `--force`.
- Perbarui bagian "Status" di `CLAUDE.md`.
- Matikan server lokal yang dinyalakan sesi ini.

## 6. Lapor

Satu tabel, bahasa awam, sehingga Martin tidak perlu bertanya lagi:

| Commit | PR | Merge | Deploy | Dicek di alamat asli |
|---|---|---|---|---|

Isi dengan ✅, ❌, atau "tidak perlu", lalu satu kalimat tentang sisa pekerjaan. Tidak ada sisa: tulis "Aman ditutup".

## Kesalahan yang pernah terjadi di sini

Belum ada.
