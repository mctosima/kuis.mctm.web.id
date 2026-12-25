import type { Question } from './logic.ts';

export const TITLE = 'Dasar Algoritma, Pertemuan 3';

export const complete: Question[] = [
  {
    type: 'multiple_choice',
    text: 'Berapa kompleksitas waktu rata-rata quicksort?',
    options: ['O(n²)', 'O(n log n)', 'O(log n)', 'O(n)'],
    correct: 2,
    explanation: 'Pembagian rata-rata cukup seimbang, jadi ada sekitar log n tingkat dan tiap tingkat memeriksa n data.',
  },
  {
    type: 'true_false',
    text: 'Binary search bisa dipakai pada larik yang belum terurut.',
    options: ['Benar', 'Salah'],
    correct: 2,
    explanation: 'Binary search membuang separuh data berdasarkan urutan. Tanpa urutan, jawabannya bisa berada di separuh yang dibuang.',
    settings: { time_limit: 20 },
  },
  {
    type: 'multiple_choice',
    text: 'Struktur data mana yang paling cocok untuk fitur batalkan (undo)?',
    options: ['Antrean (queue)', 'Tumpukan (stack)', 'Pohon biner', 'Tabel hash'],
    correct: 2,
    explanation: 'Tindakan terakhir harus dibatalkan lebih dulu. Itu pola masuk terakhir, keluar pertama.',
  },
  {
    type: 'multiple_choice',
    text: 'Seorang mahasiswa menyimpan 50.000 data peserta dalam larik yang sudah terurut menurut NIM. Ia sering mencari satu peserta, tetapi hampir tidak pernah menambah data baru. Cara mana yang paling tepat?',
    options: [
      'Pencarian berurutan dari depan, karena paling mudah ditulis',
      'Binary search, karena datanya sudah terurut dan jarang berubah',
      'Mengurutkan ulang larik setiap kali akan mencari',
    ],
    correct: 2,
    explanation: 'Data terurut yang jarang berubah adalah keadaan ideal untuk binary search: paling banyak sekitar 16 perbandingan.',
  },
  {
    type: 'multiple_choice',
    text: 'Dua program punya kompleksitas O(n) dan O(n²). Untuk n = 10, mana yang pasti lebih cepat?',
    options: ['Program O(n)', 'Program O(n²)', 'Keduanya sama cepat', 'Tidak bisa dipastikan'],
    correct: 4,
    explanation: 'Big-O menjelaskan pertumbuhan saat n membesar, bukan waktu nyata.',
    settings: { time_limit: 45 },
  },
  {
    type: 'multiple_choice',
    text: 'Berapa perbandingan paling banyak saat binary search pada 1.000 data terurut?',
    options: ['10', '100', '500', '1.000'],
    correct: 1,
    explanation: 'Setiap langkah membuang separuh data. Karena 2¹⁰ = 1.024, sepuluh langkah sudah cukup.',
    settings: { 'points.multiplier': 2 },
  },
];

const edit = (changes: Record<number, Partial<Question>>) => complete.map((q, i) => ({ ...q, ...changes[i] }));

/** Question 3 has no correct answer; question 5 misses its text and option C. */
export const unfinished = edit({
  2: { correct: 0 },
  4: { text: '', options: ['Program O(n)', 'Program O(n²)', '', 'Tidak bisa dipastikan'] },
});

/** What this window has typed but not saved. */
export const typed = edit({
  0: { explanation: 'Rata-rata ada log n tingkat, dan tiap tingkat memeriksa n data. Kasus terburuknya tetap O(n²), misalnya kalau pivot selalu data terkecil.' },
});

/** What the other window has saved in the meantime. */
export const newest = edit({
  0: { text: 'Berapa kompleksitas waktu rata-rata algoritma quicksort?' },
}).slice(0, 5);

export const tooLong = edit({
  2: { explanation: `${'Tindakan terakhir harus dibatalkan lebih dulu, dan tumpukan bekerja dengan pola itu. '.repeat(25)}`.trim() },
});
