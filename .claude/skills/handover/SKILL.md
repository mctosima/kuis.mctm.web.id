---
name: handover
description: Menutup bahasan saat ini di Khuizzz dengan rapi, menyimpan pekerjaannya ke GitHub, dan menyiapkan pesan untuk melanjutkannya di sesi atau perangkat lain. Pakai saat Martin berkata "handover", "sesi baru", "lanjut di sesi lain", "pindah sesi", "pindah ke tablet", "pindah ke laptop", dan saat bahasan sudah menyimpang dari tujuan awal sesi lalu Martin setuju pindah.
---

# Handover: Khuizzz

Sesi baru tidak tahu apa pun tentang percakapan ini. Semua yang penting harus ada di berkas atau di pesan pembukanya.

## 1. Kapan menyarankan

- Bahasan berpindah ke topik yang tidak perlu konteks sesi ini, misalnya dari alur PR ke desain layar.
- Sarankan dalam satu kalimat, lalu selesaikan dulu langkah yang sedang berjalan. Jangan menyarankan untuk pertanyaan kecil.

## 2. Periksa keadaan sebenarnya

```bash
git status -sb && git branch -vv && git log --branches --not --remotes --oneline
gh pr list --state open
```

- Tunggu atau hentikan dulu subagen yang masih bekerja, supaya tidak ada perubahan yang tertinggal.
- Pekerjaan setengah jadi: commit di cabangnya, lalu sesi utama mem-push cabang itu (bukan `main`, dan tanpa membuka PR), karena yang tidak ada di GitHub
  tidak ikut pindah. Cek dulu tidak ada kunci atau data pribadi: repo ini publik.
- Isi pesan commit terakhir dengan catatan serah terima: **Done**, **Next**, dan **Open questions**. `/mulai` membacanya di perangkat lain.
- Matikan server yang dinyalakan sesi ini.

## 3. Simpan yang perlu diingat

- Keputusan → `docs/`. Pekerjaan dan ide → `docs/BACKLOG.md`. Hal pribadi (email, server) → `CLAUDE.local.md`.
- Jangan membuat berkas handover terpisah: isinya cepat basi.

## 4. Beri pesan pembuka

Melanjutkan pekerjaan yang sama: cukup katakan "buka sesi baru dan ketik `/mulai`". Untuk topik baru, beri satu blok kode per topik, dalam bahasa Indonesia, paling banyak sekitar 15 baris, berisi:

1. **Tujuan** sesi baru dalam satu kalimat, dengan nomor backlog bila ada.
2. **Keadaan sekarang:** cabang, PR yang terbuka, apa yang sudah terbukti jalan.
3. **Keputusan Martin** yang berlaku dan belum tertulis di `docs/`. Idealnya tidak ada.
4. **Berkas yang dibaca dulu.**
5. **Langkah pertama,** dan apa yang harus ditanyakan ke Martin.

Di Mac: salin pesannya ke papan klip dengan `pbcopy`, lalu katakan: ketik `/clear`, tempel, Enter. Di cloud: Martin menyalinnya ke sesi baru.
