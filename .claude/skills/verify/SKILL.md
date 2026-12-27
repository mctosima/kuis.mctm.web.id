---
name: verify
description: Membuktikan perubahan di Khuizzz benar-benar jalan sebelum Martin melihatnya, dengan menyalakan aplikasinya, mencoba alur yang berubah, dan memeriksa tampilan ponsel serta desktop. Pakai sebelum menyatakan pekerjaan selesai, sebelum commit perubahan kode atau tampilan, selalu sebelum memberi Martin perintah PR, dan saat Martin berkata "cek", "coba dulu", "pastikan jalan", "masih error", "masih berantakan", atau "tidak muncul".
---

# Verify: Khuizzz

Martin tidak seharusnya menjadi penguji pertama. Tes yang hijau saja belum cukup: jalankan aplikasinya dan lihat hasilnya.

Dikerjakan oleh subagen, bukan sesi utama. Sesi utama memeriksa laporannya dan menyampaikannya ke Martin.

## 1. Sesuaikan dengan perubahannya

| Yang berubah | Yang dilakukan |
|---|---|
| Hanya dokumen, komentar, atau skill | Lewati skill ini |
| Logika tanpa tampilan | Tes otomatis dan langkah 2 untuk alur yang terkena |
| Tampilan atau alur pengguna | Semua langkah, hanya untuk halaman yang terkena |

Bila Martin meminta tidak diverifikasi sekarang, lewati dan tulis "belum diverifikasi" di laporan.

## 2. Nyalakan dan coba

- `npm run build` di `web/`, lalu `go run .` di `server/`. Guru di `http://localhost:3109/host`, pemain di alamat yang dicetak terminal. Bila port 3109 terpakai aplikasi lain, tambahkan `-addr :3110` dan sesuaikan alamatnya.
- Mainkan satu kuis penuh dengan satu guru dan paling sedikit dua pemain di tab terpisah: masuk, menjawab, diskusi, memilih ulang, papan skor.
- Cara cepat: `main-kuis.mjs` di folder skill ini memainkan satu kuis penuh dengan satu guru dan lima pemain, dan memeriksa pesan
  WebSocket. Cara pakainya ada di awal berkas. Alur baru yang belum tercakup tetap dicoba sendiri, atau tambahkan ke skrip itu.
- Editor soal: `main-editor.mjs`, dijalankan dengan cara yang sama (sekitar 4 menit).
- Pengaturan kuis: `main-pengaturan.mjs`, dijalankan dengan cara yang sama (sekitar 4 menit). Servernya harus belum punya preset sendiri.
- Login dan laptop yang dipakai bergantian: `main-masuk.mjs` (sekitar 1,5 menit). Skrip ini menyalakan servernya sendiri, dengan pengganti Google.
- Rumus dan kode: `main-rumus.mjs`, dengan cara yang sama (sekitar 1,5 menit).
- Tempel dari AI: `main-tempel.mjs`, dengan cara yang sama (kurang dari 1 menit).
- Masuk sebagai peserta, dengan dan tanpa nomor ID: `main-nomor.mjs`, dengan cara yang sama (kurang dari 1 menit).
- Laporan dan berkas CSV: `main-laporan.mjs` (kurang dari 1 menit). Servernya harus menyala dengan database (`KUIS_DB_URL`), dengan semua migrasi di `supabase/`.
- GitHub menjalankan `main-kuis.mjs`, `main-editor.mjs`, `main-pengaturan.mjs`, `main-rumus.mjs`, `main-tempel.mjs`, `main-masuk.mjs`, `main-nomor.mjs`, dan `cek-layar.mjs` untuk setiap PR (tes bernama `game`), serta `main-laporan.mjs` (tes bernama `database`), dan menyimpan tangkapan layarnya 7 hari di
  halaman tes. Bila Chrome tidak ada di cloud, andalkan tes itu dan katakan terus terang. Alur baru yang penting ditambahkan ke `main-kuis.mjs`.
- Fitur yang bisa dimatikan dicoba dalam keadaan hidup **dan** mati.
- Tes: `go test -race ./...` di `server/` dan `npm test` di `web/`. Jangan menjalankan uji beban.

## 3. Periksa layar ponsel dan desktop

```bash
node .claude/skills/verify/cek-layar.mjs http://localhost:3109/host http://localhost:3109/ --out <folder sementara>
```

Alat ini membuka tiap halaman di 360, 390, dan 1280 px, lalu melaporkan galat konsol, permintaan gagal, gulir mendatar, tombol
yang tertutup elemen lain, dan halaman yang lambat. Tambahkan `--gelap` bila halamannya punya mode gelap; `--cookie`,
`--simpan`, dan `--jalankan` untuk keadaan sesudah login (keterangan di awal berkasnya).

**Lolos alat belum berarti rapi.** Buka tangkapan layarnya dengan Read dan nilai sendiri: jarak dan perataan, teks terpotong,
tombol utama mudah ditemukan, panel bawah tidak menutupi isi, keadaan kosong dan galat. Bandingkan dengan permintaan Martin
butir demi butir. Ada yang kurang rapi: perbaiki dan ulangi sebelum melapor.

## 4. Kesalahan yang pernah terjadi di sini

Belum ada catatan kesalahan dari Martin di repo ini. Yang paling berisiko menurut aturannya:

- **Jawaban benar terkirim sebelum dibuka.** Periksa pesan WebSocket di sisi pemain, bukan hanya layarnya.
- **Aturan ditulis langsung di kode.** Semua angka permainan dibaca dari setelan (`docs/09-configuration.md`).
- Pemain yang terputus lalu masuk lagi harus kembali ke soal yang sama dengan skornya.
- Teks aplikasi berbahasa Indonesia; kode dan dokumen berbahasa Inggris.

## 5. Sebelum PR

- Ulangi verifikasi bila kode berubah sesudah verifikasi terakhir. Perintah PR hanya diberikan bila semuanya lolos.
- Tulis hasilnya di bagian "Verified with /verify" pada teks PR, termasuk yang belum dicoba.
- Cek daftar "Definition of done" di `docs/10-development.md`: tes untuk perbaikan bug, setelan untuk fitur opsional, `docs/`,
  `README.md`, `BACKLOG.md`, `CHANGELOG.md`.

## 6. Lapor

- Tulis apa yang dicoba, sebagai siapa, dan hasilnya. Sebutkan juga yang **belum** dicoba, misalnya di iPhone asli.
- Beri Martin alamat `http://localhost:…` bila ia perlu melihat. Di cloud, tampilkan tangkapan layar atau PDF. Jangan pernah mengunggah ke artifact claude.ai.
- Matikan hanya server yang dinyalakan sesi ini, kecuali Martin masih memakainya.
- Menemukan kesalahan baru yang bisa terulang: tambahkan satu baris ke bagian "Kesalahan yang pernah terjadi".
