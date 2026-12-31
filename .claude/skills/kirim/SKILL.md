---
name: kirim
description: Mengantar perubahan Khuizzz dari commit sampai benar-benar tayang, lalu menutup sesi tanpa sisa. Pakai saat Martin berkata "commit", "push", "PR", "merge", "deploy", "rilis", "tayangkan", "kirim", atau bertanya "sudah di-commit, merge, dan deploy?", "ada yang belum beres?", "saya mau tutup sesi". Aturannya juga berlaku untuk PR yang dibuat lewat /ship.
---

# Kirim: Khuizzz

## 1. Izin mengikuti kata Martin

| Martin berkata | Yang boleh dilakukan |
|---|---|
| "commit" | Commit di cabang sendiri, bukan di `main`, jangan push |
| "commit push" | Commit dan push cabang itu. Belum ada yang tayang di tahap ini |
| "PR" | Satu cabang per fitur kecil, jalankan `verify`, push, buka PR, review (bagian 2a), sampai CI lolos. Lapor, lalu berhenti |
| `/ship` | Diketik Martin sendiri: hasil yang sama, ditambah pemantauan PR. Tidak melakukan merge |
| "merge" | Pastikan CI lolos dan review selesai untuk commit terakhir, lalu `gh pr merge <nomor> --merge --match-head-commit <sha>` |
| "tayangkan" | Merge PR yang dibahas, tunggu **Release**, sebutkan isi lain yang ikut tayang, lalu minta persetujuan Martin di chat (bagian 3) |
| "deploy", "rilis" | Minta persetujuan Martin di chat untuk rilis `main` yang sedang menunggu (bagian 3). PR yang masih terbuka tidak ikut |

Satu perintah hanya untuk PR yang sedang dibahas. Paling banyak 3 PR terbuka; sudah tiga, selesaikan salah satunya dulu.

Di cloud (Claude project atau web): bila agen tidak bisa membuka PR, Martin menekan **Create PR**.

Kata "lanjut", "oke", "bagus", atau CI yang hijau bukan perintah merge atau deploy. Ragu: tanya lewat AskUserQuestion.

**Pengecualian:** PR yang hanya berisi catatan (`docs/BACKLOG.md`, `docs/CHANGELOG.md`) boleh di-merge tanpa perintah, hanya lewat `deploy/merge-docs.sh <nomor>`,
lalu dilaporkan. CI masih berjalan: tunggu, lalu ulangi. Ditolak karena hal lain: tunggu "merge", lalu pakai cara di tabel. Bila Martin meminta "commit", "PR", atau `/ship`, berhenti di sana. Rilis tetap
menunggu persetujuan Martin.

## 2. Sebelum commit

1. Jalankan skill `verify` untuk perubahan kode atau tampilan, kecuali Martin meminta dilewati.
2. `git status` dan `git diff`: stage hanya berkas milik tugas ini. Perubahan sesi lain dibiarkan dan disebut di laporan.
3. Pastikan tidak ada kunci, `.env`, atau data mahasiswa.
4. Pesan commit berbahasa Inggris. Perbarui `docs/` bila keputusan berubah.

## 2a. Pemeriksaan kode sebelum merge

Wajib untuk setiap PR yang mengubah kode. Aturan lengkap: `docs/10-development.md`, bagian "Code review".

1. Claude lain yang tidak menulis kodenya menjalankan skill `code-review` pada seluruh PR lewat subagen baru, dengan kedalaman dari tabel di dokumen itu (`high`, atau `low` untuk perubahan kecil berisiko rendah). Bila `/ship` sudah menjalankannya untuk commit terakhir, jangan diulang.
2. Baca juga komentar di PR, tetapi jangan menunggu Codex atau Copilot.
3. Buktikan tiap temuan, perbaiki yang benar di PR yang sama, jalankan `verify` lagi, dan periksa ulang perbaikan yang mengubah cara kerja.
4. Lapor ke Martin: siapa yang memeriksa, temuannya, dan yang sengaja tidak diperbaiki. Baru sesudah itu katakan PR boleh di-merge.

## 3. Kirim

1. Cek `README.md` dan tangkapan layarnya, `docs/CHANGELOG.md`, dan `docs/BACKLOG.md` (sekali per kumpulan PR), lalu commit di cabang untuk repo **publik** `mctosima/kuis.mctm.web.id`. Catatan pribadi hanya di `CLAUDE.local.md`.
2. **Deploy berjalan dari GitHub** (`docs/06-technical.md`, bagian "Deployment"). Sesudah merge ke `main` dan CI lolos, **Release** membangun sekali lalu menunggu
   persetujuan Martin. Kumpulkan beberapa PR untuk satu rilis, kecuali perbaikan mendesak. Migrasi baru dipasang oleh rilis yang sama, jadi satu persetujuan cukup.
3. **Martin menyetujui di chat, agen yang menekan tombolnya** (`docs/10-development.md`, "Approving a release"). Tanyakan lewat AskUserQuestion untuk setiap rilis:
   sebutkan isinya dan bahwa server menyala ulang, jadi jangan saat ada kuis berjalan. Hanya sesudah "ya" yang jelas, setujui rilis itu saja:
   `gh api repos/{owner}/{repo}/actions/runs/<id>/pending_deployments --jq '.[].environment.id'`, lalu
   `gh api -X POST repos/{owner}/{repo}/actions/runs/<id>/pending_deployments -F "environment_ids[]=<id lingkungan>" -f state=approved -f comment="Approved by Martin in chat"`.
   Bila tidak bisa, misalnya di cloud, beri tautannya.

## 4. Buktikan sudah tayang

- **Release** di GitHub hijau, dan `commit` di `https://kuis.mctm.web.id/version.json` serta `https://kuis-api.mctm.web.id/version` sama dengan commit yang dirilis.
- Belum disetujui: laporkan "sudah di-merge, belum tayang".

Jangan menulis "sudah tayang" hanya karena perintah deploy selesai. Yang dihitung adalah perubahannya terlihat di alamat asli.

## 5. Tutup sesi

Cek semuanya, jangan mengandalkan ingatan:

```bash
git status -sb && git log --branches --not --remotes --oneline   # belum di-commit / belum di-push
gh pr list --state open                                          # PR menggantung
git worktree list                                                # folder kerja sisa
```

- Dari folder utama repo: `deploy/clean-worktrees.sh` menampilkan worktree yang selesai, milik sesi mana pun, dan `--delete` menghapusnya. Untuk PR
  yang baru di-merge, sebut foldernya: `deploy/clean-worktrees.sh --delete .claude/worktrees/<nama>`. Yang dibiarkan skrip tidak dihapus paksa.
- Perbarui bagian "Status" di `CLAUDE.md`.
- Matikan server lokal yang dinyalakan sesi ini.

## 6. Lapor

Satu tabel, bahasa awam, sehingga Martin tidak perlu bertanya lagi:

| Commit | PR | Merge | Deploy | Dicek di alamat asli |
|---|---|---|---|---|

Isi dengan ✅, ❌, atau "tidak perlu", lalu satu kalimat tentang sisa pekerjaan. Tidak ada sisa: tulis "Aman ditutup".

## Kesalahan yang pernah terjadi di sini

Belum ada.
