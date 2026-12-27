// Every word the user sees. To add English, add a second object of this shape.
import type { ChangedSetting, Level, RevoteScoring } from './types';

const number = new Intl.NumberFormat('id-ID');
const minus = (text: string) => text.replace('-', '−');

export const score = (n: number) => minus(number.format(n));
export const gain = (n: number) => (n > 0 ? '+' : '') + minus(number.format(n));
export const letter = (i: number) => String.fromCharCode(65 + i);
export const spacedCode = (code: string) => `${code.slice(0, 3)}\u00a0${code.slice(3)}`;

const listing = new Intl.ListFormat('id-ID', { type: 'conjunction' });

const revote: Record<RevoteScoring, string> = {
  half_half: 'Nilai soal ini: setengah dari jawaban pertama, setengah dari jawaban ulang.',
  last: 'Nilai soal ini diambil dari jawaban ulang saja.',
  first: 'Nilai soal ini tetap diambil dari jawaban pertama.',
  unscored: 'Soal ini tidak dinilai.',
};

/** The questions that the prompt for an AI shows. The page never takes them for questions of the AI. */
const examples: Record<string, string> = {
  multiple_choice: String.raw`  {
    "type": "multiple_choice",
    "text": "Berapa nilai $\\frac{1}{2} + \\frac{1}{4}$?",
    "options": ["$\\frac{2}{6}$", "$\\frac{3}{4}$", "$\\frac{1}{6}$", "$\\frac{1}{8}$"],
    "correct": 2,
    "explanation": "Samakan penyebutnya: $\\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}$."
  }`,
  true_false: `  {
    "type": "true_false",
    "text": "Matahari adalah sebuah planet.",
    "options": ["Benar", "Salah"],
    "correct": 2,
    "explanation": "Matahari adalah bintang."
  }`,
};

export const id = {
  appName: 'Khuizzz',
  tagline: 'The smartest draw in the West.',
  join: {
    intro: 'Masuk dengan kode',
    code: 'Kode',
    codeHint: 'Enam angka di layar kelas',
    name: 'Nama panggilan',
    submit: 'Masuk',
    // When the quiz asks for an ID number. Its name and hint come from the host.
    oneMore: 'Satu isian lagi',
    as: (name: string, code: string) => `${name}, kode ${spacedCode(code)}`,
    change: 'Ubah',
    changeLabel: 'Ubah nama atau kode',
    mayBeEmpty: '(boleh dikosongkan)',
    idPrivate: 'Disimpan untuk pengajar. Tidak tampil di layar kelas atau di HP peserta lain.',
    idMissing: (label: string) => `Isi ${label} dulu supaya bisa masuk.`,
    idTooLong: (max: number) => `Paling banyak ${max} karakter. Periksa lagi yang kamu ketik.`,
  },
  errors: {
    not_found: 'Kode ini tidak ditemukan. Periksa lagi angka di layar kelas.',
    locked: 'Ruang sudah dikunci. Minta pengajar membukanya.',
    late_blocked: 'Kuis sudah dimulai dan peserta baru tidak bisa masuk.',
    finished: 'Kuis ini sudah selesai.',
    too_many_codes: 'Terlalu banyak kode salah dari Wi-Fi ini. Tunggu sebentar, lalu coba lagi.',
    server_full: 'Server sedang penuh. Coba lagi beberapa menit lagi.',
    game_full: 'Kuis ini sudah penuh.',
    name_invalid: 'Isi nama 1 sampai 20 huruf.',
    name_taken: 'Nama ini sudah dipakai. Tambahkan inisial, misalnya.',
    code_format: 'Kode terdiri dari 6 angka.',
    kicked: 'Pengajar mengeluarkanmu dari kuis ini.',
    replaced: 'Kuis ini dibuka di jendela lain.',
    ended: 'Kuis ini sudah ditutup.',
    cancelled: 'Pengajar menutup ruang ini. Kuisnya batal.',
  } as Record<string, string>,
  reopen: 'Lanjutkan di sini',
  reconnecting: 'Koneksi terputus. Menyambung lagi…',
  loading: 'Memuat…',

  warmup: 'Pemanasan',
  warmupNote: 'Pemanasan, tidak dinilai',
  questionOf: (n: number, total: number) => `Soal ${n} dari ${total}`,
  revoteTag: 'Jawab ulang',
  paused: 'Kuis dijeda',
  multiplier: (n: number) => (n === 0 ? 'Tidak dinilai' : `Poin ×${n}`),
  timeLeft: 'Sisa waktu',
  revoteScoring: revote,
  correct: 'Jawaban benar',

  range: ({ range }: Pick<Level, 'range'>) => {
    if (!range.best) return 'Tidak pernah paling untung';
    if (range.from <= 0 && range.to >= 100) return 'Selalu paling untung';
    if (range.from <= 0) return `Paling untung kalau peluang benarmu di bawah ${range.to}%`;
    if (range.to >= 100) return `Paling untung kalau peluang benarmu di atas ${range.from}%`;
    return `Paling untung kalau peluang benarmu ${range.from}–${range.to}%`;
  },

  player: {
    hello: (name: string) => `Halo, ${name}`,
    lobby: 'Kamu sudah masuk. Kuis dimulai sebentar lagi.',
    yourAnswer: 'Jawabanmu',
    howSure: 'Seberapa yakin?',
    ifRight: 'benar',
    ifWrong: 'salah',
    change: 'Ganti jawaban',
    lockedIn: 'Jawaban terkunci',
    saving: 'Menyimpan…',
    waiting: 'Menunggu teman yang lain.',
    pickLetter: 'Pilih huruf sesuai layar kelas',
    paused: 'Server sempat berhenti. Jawaban yang sudah terkunci aman. Kuis berlanjut setelah pengajar menekan Lanjutkan.',
    closed: 'Waktu menjawab selesai',
    lookUp: 'Lihat layar kelas.',
    noAnswer: 'Kamu belum menjawab soal ini.',
    firstAnswer: 'Jawaban pertamamu',
    right: 'Benar',
    wrong: 'Belum tepat',
    missed: 'Tidak menjawab',
    perRound: (first: string, second: string) => `Jawaban pertama ${first}, jawaban ulang ${second}.`,
    saved: 'Jawabanmu tersimpan',
    hiddenAnswer: 'Jawaban benar belum ditampilkan.',
    sureButWrong: 'Kamu yakin, padahal keliru. Bagian ini yang paling perlu kamu pelajari lagi.',
    wouldBe: (points: string) => `Pemanasan tidak dinilai. Kalau dinilai: ${points}`,
    total: 'Total',
    rank: 'Peringkat',
    rankOf: (rank: number, of: number) => `${rank} dari ${of}`,
    done: 'Kuis selesai',
    relearn: 'Pelajari lagi ini dulu',
    relearnNote: 'Kamu menjawabnya dengan yakin, tetapi keliru.',
    allAnswers: 'Semua jawabanmu',
    another: 'Masuk ke kuis lain',
  },

  privacy: {
    link: 'Data yang disimpan',
    title: 'Data yang disimpan Khuizzz',
    summary:
      'Khuizzz menyimpan nama panggilan dan jawaban peserta, nomor ID kalau kuisnya meminta, serta nama dan email pengajar. Tidak ada iklan atau pelacak, dan data ini tidak dijual.',
    sections: [
      {
        title: 'Kalau kamu peserta',
        intro: 'Kamu tidak perlu akun, dan nama panggilanmu tidak harus nama asli.',
        points: [
          'Nama panggilan yang kamu ketik dan waktu kamu masuk ke kuis.',
          'Nomor ID yang kamu isi, misalnya NIM. Ini hanya ada kalau pengajar memintanya, dan kadang boleh dikosongkan.',
          'Jawabanmu di setiap soal beserta waktunya, tingkat keyakinanmu, lama menjawab, dan poinmu.',
        ],
      },
      {
        title: 'Kalau kamu masuk dengan Google',
        points: [
          'Nama, alamat email, dan nomor akun Google-mu. Kata sandimu tidak pernah kami terima.',
          'Waktu pertama dan terakhir kamu masuk.',
          'Kuis yang kamu buat di "Kuis saya", beserta soalnya, sampai kamu menghapusnya.',
          'Kuis yang pernah kamu buka untuk peserta, beserta soal dan hasilnya. Ini tetap tersimpan walaupun kuisnya kamu hapus dari "Kuis saya".',
        ],
      },
      {
        title: 'Yang tersimpan di perangkatmu',
        points: [
          'Peserta: kode ruang dan kunci acak, supaya kamu bisa kembali ke kuis yang sama.',
          'Pengajar: kode, alamat, dan kunci acak kuis yang sedang dibuka. Selama proses masuk ada cookie sementara 10 menit, lalu cookie masuk yang berlaku 14 hari atau sampai kamu keluar.',
        ],
      },
      {
        title: 'Siapa yang bisa melihatnya',
        points: [
          'Seisi kelas: nama panggilan di layar depan, serta total poin dan poin setiap soal di papan peringkat. Dari poin itu, orang lain bisa menebak apakah kamu benar dan seberapa yakin. Diagram jawaban hanya menampilkan jumlah, tanpa nama.',
          'Nomor ID tidak tampil di layar kelas, di HP peserta lain, atau di halaman pengajar. Nanti nomor ini akan tampil di laporan untuk pengajar yang membuka kuisnya.',
          'Pengelola Khuizzz: semua data di atas, untuk menjalankan dan memperbaiki aplikasi.',
          'Layanan yang kami pakai: Google untuk masuk, Cloudflare untuk mengantar situs, dan Supabase untuk menyimpan data di Seoul, Korea Selatan. Seperti situs lain, layanan ini juga menerima alamat internet (IP) perangkatmu atau server kami.',
        ],
      },
    ],
    deletion: 'Berapa lama disimpan',
    keeping: 'Untuk sekarang, data belum dihapus otomatis. Kami sedang menyiapkan penghapusan otomatis data peserta setelah 90 hari.',
    request: 'Kamu bisa minta datamu dihapus kapan saja. Sebutkan nama panggilan, tanggal, dan judul kuisnya, atau email akun Google-mu.',
    contact: 'Hubungi pengelola Khuizzz',
    updated: 'Terakhir diperbarui 26 Desember 2026.',
    back: 'Kembali',
  },

  login: {
    title: 'Masuk sebagai pengajar',
    intro: 'Pakai akun Google untuk membuka kuis. Peserta tidak perlu masuk di sini.',
    withGoogle: 'Masuk dengan Google',
    opening: 'Membuka Google…',
    logout: 'Keluar',
    ended: 'Sesi masukmu sudah berakhir.',
    again: 'Masuk lagi',
    awayTitle: 'Masuk lagi untuk membuka halaman ini',
    awayBody: 'Masuk di tab baru dengan akun yang sama, lalu kembali ke sini. Tulisan yang belum tersimpan masih ada selama halaman ini tidak ditutup.',
    awayDone: 'Sudah masuk, lanjutkan',
    awaySafe: 'Tulisan yang belum tersimpan masih ada selama halaman ini tidak ditutup.',
    notHost: 'Akun ini belum bisa membuka kuis',
    notHostBody: (email: string) => `Kamu masuk sebagai ${email}. Untuk sekarang, hanya pengelola Khuizzz yang bisa membuka kuis.`,
    wrongAddress: (address: string) => `Login Google hanya jalan di ${address}. Buka alamat itu di laptop yang menjalankan Khuizzz.`,
    problems: {
      failed: 'Server belum bisa memeriksa akunmu. Coba lagi sebentar lagi.',
      login_failed: 'Google belum bisa memastikan akunmu. Coba masuk lagi.',
      login_expired: 'Proses masuk terlalu lama atau dimulai di jendela lain. Coba masuk lagi.',
      email_unverified: 'Alamat email akun Google ini belum terverifikasi. Verifikasi dulu di Google, atau pakai akun lain.',
    } as Record<string, string>,
  },

  quizzes: {
    title: 'Kuis saya',
    running: 'Lanjutkan kuis yang berjalan',
    create: 'Buat kuis',
    createAndWrite: 'Buat dan tulis soal',
    creating: 'Membuat…',
    name: 'Judul kuis',
    save: 'Simpan',
    saving: 'Menyimpan…',
    rename: 'Ganti nama',
    copy: 'Duplikat',
    copyTitle: (title: string) => `Salinan ${title}`,
    delete: 'Hapus',
    deleting: 'Menghapus…',
    deleteTitle: (title: string) => `Hapus “${title}”?`,
    deleteBody: 'Kuis dan soalnya hilang selamanya. Hasil kuis yang sudah dimainkan tetap tersimpan.',
    created: (title: string) => `“${title}” sudah dibuat.`,
    renamed: (title: string) => `Judulnya sekarang “${title}”.`,
    deleted: (title: string) => `“${title}” sudah dihapus.`,
    none: 'Belum ada kuis di sini. Buat kuis baru, atau duplikat kuis contoh di bawah untuk mulai dari soal yang sudah jadi.',
    noQuestions: 'Belum ada soal',
    noQuestionsBody: 'Kuis ini belum punya soal, jadi belum bisa dimainkan.',
    edit: 'Edit soal',
    write: 'Tulis soal',
    complete: 'Lengkapi soal',
    unfinished: (n: number) => `${n} soal belum selesai`,
    unfinishedBody: (n: number, total: number) => `Kuis ini belum bisa dimainkan. ${n} dari ${total} soal belum selesai.`,
    sample: 'Kuis contoh',
    missing: 'Kuis ini tidak ada. Mungkin sudah dihapus.',
    problems: {
      title_invalid: 'Isi judul kuisnya dulu.',
      quiz_limit: 'Jumlah kuismu sudah mencapai batas. Hapus kuis yang tidak dipakai dulu.',
      quiz_not_found: 'Kuis ini tidak ada. Mungkin sudah dihapus di jendela lain.',
      quiz_invalid: 'Berkas kuis contoh belum bisa dibaca.',
      failed: 'Perubahan belum tersimpan. Coba lagi sebentar lagi.',
      login_required: 'Sesi masukmu sudah berakhir. Muat ulang halaman ini untuk masuk lagi.',
      not_host: 'Akun ini belum bisa membuat kuis.',
    } as Record<string, string>,
  },

  editor: {
    list: 'Daftar soal',
    back: 'Kuis saya',
    allQuestions: 'Semua soal',
    question: (n: number) => `Soal ${n}`,
    empty: 'Kuis ini belum punya soal. Yang kamu tulis langsung tersimpan sendiri.',
    writeFirst: 'Tulis soal pertama',
    add: 'Tambah soal',
    next: 'Soal berikutnya',
    fullQuiz: (max: number) => `Sudah ${max} soal, paling banyak untuk satu kuis.`,
    cannotPlay: (n: number) => `, ${n} belum selesai. Kuis belum bisa dimainkan.`,
    noText: 'Belum ada pertanyaan',
    drag: 'Seret untuk mengubah urutan',
    moved: (from: number, to: number, total: number) => `Soal ${from} pindah ke urutan ${to} dari ${total}.`,

    saved: 'Tersimpan',
    saving: 'Menyimpan…',
    notSaved: 'Belum tersimpan',

    up: 'Naik',
    upLabel: 'Naik, geser soal ini ke atas',
    down: 'Turun',
    downLabel: 'Turun, geser soal ini ke bawah',
    delete: 'Hapus',
    deleteLabel: 'Hapus soal ini',
    type: 'Jenis soal',
    types: { multiple_choice: 'Pilihan ganda', true_false: 'Benar atau salah' } as Record<string, string>,
    trueFalse: ['Benar', 'Salah'],
    otherType: 'Jenis soal ini belum dikenal halaman ini. Isinya tetap tersimpan seperti semula. Muat ulang halaman ini setelah semuanya tersimpan.',
    text: 'Pertanyaan',
    textHint: 'Tulis pertanyaannya…',
    options: 'Pilihan jawaban',
    optionLabel: (i: number) => `Isi pilihan ${letter(i)}`,
    optionHint: (i: number) => `Isi pilihan ${letter(i)}…`,
    optionCorrect: (i: number) => `Pilihan ${letter(i)} jawaban yang benar`,
    optionDelete: (i: number) => `Hapus pilihan ${letter(i)}`,
    correct: 'Jawaban benar',
    lostCorrect: 'Jawaban yang tadi benar sudah dihapus. Tandai jawaban benar yang baru.',
    addOption: 'Tambah pilihan',
    fullQuestion: (max: number) => `Sudah ${max} pilihan, paling banyak untuk satu soal.`,
    explanation: 'Penjelasan',
    explanationNote: '(boleh kosong, tampil setelah jawaban dibuka)',
    explanationHint: 'Kenapa jawaban itu benar…',
    ownSettings: 'Soal ini punya aturan sendiri, misalnya batas waktu. Aturan itu tidak berubah.',
    settings: {
      'confidence.enabled': 'tanya keyakinan', 'points.correct': 'poin jawaban benar', 'points.wrong': 'poin jawaban salah', 'points.multiplier': 'pengali poin',
      'speed_bonus.max': 'bonus kecepatan', time_limit: 'batas waktu', 'discussion.enabled': 'diskusi dan jawab ulang', 'discussion.duration': 'lama diskusi',
      'reveal.correct_answer': 'tampilkan jawaban benar',
    } as Record<string, string>,
    settingInvalid: (name: string) => `Aturan khusus soal ini tidak bisa dipakai: ${name}. Perubahan belum disimpan sampai aturan itu dilepas.`,
    settingRemove: 'Lepas aturan ini',
    settingRemoved: 'Aturan khusus dilepas. Soal ini sekarang mengikuti aturan kuis.',
    count: (n: number, max: number) => `${number.format(n)} dari ${number.format(max)} karakter`,

    // Math and code. A formula that cannot be shown never blocks anything.
    brokenMath: (sources: string[], defines: boolean) =>
      `Rumus ini tidak bisa ditampilkan: ${listing.format(sources)}. Peserta melihat tulisannya apa adanya. ${defines ? 'Perintah buatan sendiri, seperti dengan \\def atau \\newcommand, tidak bisa dipakai. Tulis rumusnya langsung.' : 'Periksa penulisan LaTeX-nya.'}`,
    rich: {
      title: 'Cara menulis rumus dan kode',
      body: 'Berlaku untuk pertanyaan, pilihan, dan penjelasan. Rumus ditulis dalam LaTeX.',
      inline: 'Rumus di dalam kalimat',
      display: 'Rumus di baris sendiri',
      code: 'Kode di dalam kalimat',
      block: 'Beberapa baris kode, dengan nama bahasanya',
      dollar: 'Tanda dolar biasa',
      dollarNote: 'Harga seperti $5 bisa ditulis langsung. Pakai \\$ kalau harganya terbaca sebagai rumus.',
      shown: 'Tampil sebagai',
    },

    // What is wrong, beside its field.
    issues: {
      text_missing: 'Pertanyaannya belum ditulis.',
      option_empty: 'Pilihan ini masih kosong.',
      optionEmptyExtra: 'Masih kosong. Isi atau hapus pilihan ini.',
      correct_missing: 'Jawaban benar belum ditandai.',
      correct_invalid: 'Tandai ulang jawaban yang benar.',
      type_unknown: 'Jenis soal ini tidak bisa dimainkan. Pilih salah satu jenis di atas, atau hapus soal ini. Perubahan belum disimpan sampai ini beres.',
      other: 'Ada bagian soal ini yang belum bisa disimpan. Coba ubah atau hapus soal ini.',
    } as Record<string, string>,
    over: (extra: number, max: number) => `Kelebihan ${number.format(extra)} karakter. Paling banyak ${number.format(max)}. Perubahan belum disimpan sampai ini dipendekkan.`,
    tooFew: (min: number) => `Perlu paling sedikit ${min} pilihan.`,
    tooMany: (max: number) => `Pilihannya terlalu banyak. Paling banyak ${max} untuk jenis soal ini, jadi hapus sebagian.`,

    // The same on one line, for a whole question.
    missing: (parts: string[]) => `Belum ada: ${listing.format(parts)}`,
    tooLong: (parts: string[]) => `Terlalu panjang: ${listing.format(parts)}`,
    wrong: (parts: string[]) => `Perlu diperbaiki: ${listing.format(parts)}`,
    option: (i: number) => `pilihan ${letter(i)}`,
    optionCount: (n: number) => `${n} pilihan`,
    parts: {
      text_missing: 'pertanyaan', text_too_long: 'pertanyaan', correct_missing: 'jawaban benar', correct_invalid: 'jawaban benar', options_too_few: 'pilihan',
      options_too_many: 'jumlah pilihan', explanation_too_long: 'penjelasan', type_unknown: 'jenis soal', setting_invalid: 'aturan khusus', other: 'isi soal',
    } as Record<string, string>,

    preview: {
      open: 'Lihat di HP',
      title: 'Tampilan di HP peserta',
      close: 'Tutup',
      lettersOnly: 'Di kuis ini, teks soal hanya ada di layar kelas.',
      option: (i: number) => `Pilihan ${letter(i)}`,
    },

    // Questions from an AI: the prompt, what the teacher pastes, and the review.
    paste: {
      open: 'Tempel dari AI',
      close: 'Tutup',
      lead: 'Minta AI apa saja menulis soal, lalu tempel jawabannya di sini. Tidak ada yang masuk ke kuis sebelum kamu memeriksanya.',
      copyTitle: '1. Salin perintah untuk AI',
      topic: 'Soal tentang apa?',
      topicNote: '(boleh kosong, nanti AI yang bertanya)',
      topicHint: 'Misalnya: 10 soal fotosintesis untuk kelas 8',
      copy: 'Salin perintah',
      copied: 'Tersalin. Tempel di AI pilihanmu, lalu salin seluruh jawabannya.',
      copyRefused: 'Browser tidak mengizinkan salin otomatis. Perintahnya sudah dipilih di bawah ini, jadi tinggal disalin sendiri.',
      show: 'Lihat perintahnya',
      prompt: 'Perintah untuk AI',
      pasteTitle: '2. Tempel jawaban AI',
      answer: 'Jawaban AI',
      answerHint: 'Tempel seluruh jawaban AI di sini…',
      read: 'Periksa soal',
      failed: {
        empty: 'Belum ada yang ditempel. Salin jawaban AI, lalu tempel di sini.',
        too_long: 'Teks ini terlalu panjang untuk satu kuis. Tempel sebagian dulu, atau minta AI menulis lebih sedikit soal.',
        no_json: 'Tidak ada soal di teks ini. Pastikan yang disalin adalah jawaban AI, bukan perintahnya, dan AI menjawab dalam format yang diminta. Kalau tidak, kirim perintahnya sekali lagi.',
        prompt: 'Ini perintahnya, bukan jawaban AI. Kirim perintah ini ke AI, lalu salin dan tempel seluruh jawabannya.',
        no_questions: 'Tidak ada soal yang dikenali di teks ini. Kirim perintahnya sekali lagi ke AI, lalu salin seluruh jawabannya.',
        unreadable: 'Format jawaban ini rusak, jadi soalnya tidak bisa dibaca. Minta AI: “Tulis ulang semuanya sebagai JSON yang benar”, lalu tempel jawaban barunya.',
        cut_off: 'Jawaban AI terpotong sebelum soal pertama selesai. Salin lagi seluruh jawabannya, atau minta AI menulis lebih sedikit soal.',
      },

      reviewTitle: '3. Periksa soalnya',
      careful: 'AI bisa salah. Periksa isi dan jawaban benar setiap soal sebelum ditambahkan.',
      cutOff: (n: number) => `Jawaban AI terpotong. ${n} soal yang utuh ada di bawah, sisanya tidak ada. Minta AI: “Lanjutkan dari soal berikutnya, dengan format yang sama.”`,
      lost: (all: number[]) => `Soal ${listing.format(all.map(String))} tidak bisa dibaca karena formatnya rusak. Minta AI menulis ulang soal itu saja. Awalnya:`,
      lostMany: (n: number) => `${n} soal tidak bisa dibaca karena formatnya rusak. Minta AI menulis ulang soal-soal itu saja. Yang pertama:`,
      nextAnswer: 'Sesudah itu tekan Kembali, ganti isi kotaknya dengan jawaban baru, lalu tekan Periksa soal. Soal di bawah ini tetap ada, juga yang sudah kamu ubah.',
      kept: (n: number) => `${n} soal dari jawaban sebelumnya tetap ada. Soal dari jawaban baru masuk di belakangnya.`,
      repeated: (known: number, replaced: number, kept: number) =>
        [
          known > 0 && `${known} soal dari teks ini sudah ada di bawah, jadi tidak diulang. Perubahanmu tetap dipakai.`,
          replaced > 0 && `${replaced} soal diganti dengan versi baru dari teks ini.`,
          kept > 0 && `${kept} soal punya versi baru di teks ini, tetapi sudah kamu ubah, jadi versimu yang tetap dipakai.`,
        ].filter(Boolean).join(' '),
      examplesLeft: (n: number) => `${n} soal contoh dari perintahnya tidak diambil.`,
      more: (n: number, max: number) => `Satu kuis paling banyak ${max} soal, jadi ${n} soal terakhir tidak diambil.`,
      fromZero: 'AI mungkin menghitung nomor jawaban dari 0, bukan dari 1. Kalau begitu, tanda jawaban benar bergeser di semua soal. Periksa satu per satu, atau minta AI menghitung dari 1.',
      use: (n: number) => `Soal ${n}`,
      left: 'Tidak ikut ditambahkan',
      isCorrect: 'Jawaban benar',
      explanation: 'Penjelasan:',
      cut: 'Soal ini panjang sekali, jadi hanya bagian awalnya yang diambil.',
      guessed: 'Sepertinya AI lupa menandai tanda kutip di dalam soal ini, jadi awal dan akhir teksnya mungkin salah. Cocokkan pertanyaan, jumlah dan isi pilihan, jawaban benar, dan penjelasannya dengan jawaban AI.',
      checked: 'Sudah cocok',
      damaged: (commands: string[]) => `Ada rumus yang kehilangan garis miring terbalik: ${listing.format(commands)}.`,
      repair: 'Perbaiki rumusnya',
      fine: 'Biarkan apa adanya',
      damagedMany: (n: number) => `Rumus di ${n} soal kehilangan garis miring terbalik, karena AI tidak menulisnya dua kali.`,
      repairAll: (n: number) => `Perbaiki rumus di ${n} soal`,
      repaired: 'Rumusnya diperbaiki. Periksa hasilnya.',
      fix: 'Perbaiki',
      edit: 'Ubah',
      done: 'Selesai mengubah',
      about: (what: string, n: number) => `${what}, soal ${n}`,
      waiting: (n: number) => `${n} soal perlu diperbaiki dulu, jadi belum ikut.`,
      leftOut: (n: number) => `${n} soal tidak ikut.`,
      over: (room: number, over: number) => `Kuis ini hanya muat ${room} soal lagi. Hilangkan centang ${over} soal dulu.`,
      nothing: 'Belum ada soal yang bisa ditambahkan.',
      leaveTitle: 'Masih ada soal dari AI yang belum ditambahkan',
      leaveBody: (n: number) => `${n} soal menunggu di “Tempel dari AI”. Kalau keluar sekarang, soal itu hilang.`,
      leave: 'Keluar saja',
      add: (n: number) => (n ? `Tambahkan ${n} soal` : 'Tambahkan soal'),
      back: 'Kembali',
      added: (n: number, from: number, waiting: number) =>
        `${n === 1 ? `1 soal dari AI ditambahkan sebagai soal ${from}.` : `${n} soal dari AI ditambahkan sebagai soal ${from} sampai ${from + n - 1}.`}${waiting ? ` ${waiting} soal lagi menunggu diperbaiki di “Tempel dari AI”.` : ''}`,

      examples,
      /** What the teacher gives to the AI. types: those that the editor offers. */
      write: ({ topic, types, limits, room }: { topic: string; types: { name: string; min: number; max: number }[]; limits: { text: number; option: number; explanation: number }; room: number }) => {
        const about: Record<string, (min: number, max: number) => string> = {
          multiple_choice: (min, max) => `- "multiple_choice": pilihan ganda dengan ${min} sampai ${max} pilihan, dan tepat satu yang benar. Biasanya 4 pilihan.`,
          true_false: () => '- "true_false": pernyataan yang benar atau salah. Isi "options" selalu ["Benar", "Salah"].',
        };
        const known = types.filter(({ name }) => about[name]);
        return String.raw`Bantu saya menulis soal kuis untuk kelas saya.

${topic ? `Permintaan saya: ${topic}` : 'Sebelum menulis soal, tanyakan dulu kepada saya: topiknya, untuk siapa, dan berapa soal.'}

Isi soal:
- Tulis dalam bahasa Indonesia, kecuali saya meminta bahasa lain.
- Pastikan jawaban benarnya memang benar. Pilihan yang salah harus masuk akal, misalnya dari salah paham yang sering terjadi.
- Ubah-ubah letak jawaban benar.
- Tulis penjelasan singkat kenapa jawabannya benar.
- Paling banyak ${room} soal. Pertanyaan paling panjang ${number.format(limits.text)} karakter, setiap pilihan ${number.format(limits.option)}, dan penjelasan ${number.format(limits.explanation)}.

Jenis soal ("type"):
${known.map(({ name, min, max }) => about[name](min, max)).join('\n')}

Format jawaban: hanya satu blok kode berisi JSON yang valid, tanpa kalimat lain, persis seperti contoh ini:

{"questions": [
${known.map(({ name }) => examples[name]).join(',\n')}
]}

Aturan format:
- "correct" adalah nomor pilihan yang benar, dihitung dari 1. Pilihan pertama adalah 1, bukan 0.
- Jangan menulis huruf A, B, C di depan pilihan.
- Tanda kutip di dalam teks ditulis \" dan baris baru ditulis \n.
- Rumus ditulis dalam LaTeX di antara tanda dolar: $x^2$ di dalam kalimat, $$x^2$$ di baris sendiri. Jangan ada spasi tepat sesudah tanda dolar pembuka atau tepat sebelum tanda dolar penutup. Jangan pakai \( \) atau \[ \].
- PENTING: setiap garis miring terbalik LaTeX ditulis dua kali di dalam JSON. Tulis $\\frac{1}{2}$ dan $\\theta$, bukan $\frac{1}{2}$ dan $\theta$.
- Kode pendek ditulis di antara tanda ${'`'}. Kode beberapa baris ditulis seperti ini, dengan nama bahasanya: "${'```'}python\nprint(1)\n${'```'}"
- Selain rumus dan kode, tulis teks biasa tanpa Markdown atau HTML.`;
      },
    },

    quote: (text: string, max = 40) => {
      const all = [...text.trim().replace(/\s+/g, ' ')];
      return all.length ? `“${all.slice(0, max).join('')}${all.length > max ? '…' : ''}”` : '';
    },
    questionDeleted: (n: number, quote: string) => `Soal ${n}, ${quote || 'masih kosong'}, dihapus.`,
    optionDeleted: (quote: string) => `Pilihan ${quote || 'kosong'} dihapus.`,
    undo: 'Kembalikan',
    undone: 'Dikembalikan.',
    undoFullOptions: 'Untuk mengembalikannya, kurangi satu pilihan dulu.',
    undoFullQuestions: 'Untuk mengembalikannya, kurangi satu soal dulu.',
    undoClose: 'Tutup pemberitahuan',

    // Why the last change is not saved. Each says that nothing typed is lost, and what to do.
    lead: 'Perubahan terakhir belum tersimpan.',
    trouble: {
      offline: { title: 'Server Khuizzz tidak menjawab.', body: 'Tulisanmu aman selama halaman ini terbuka. Kamu bisa terus menulis, dan Khuizzz mencoba lagi sendiri.' },
      failed: { title: 'Server Khuizzz sedang bermasalah.', body: 'Tulisanmu aman selama halaman ini terbuka. Kamu bisa terus menulis, dan Khuizzz mencoba lagi sendiri.' },
      login_required: { title: 'Sesi masukmu sudah berakhir.', body: 'Tulisanmu masih ada di halaman ini. Masuk lagi di tab baru, lalu kembali ke sini dan lanjutkan menyimpan.' },
      not_host: { title: 'Akun yang sedang masuk belum bisa menyimpan kuis.', body: 'Tulisanmu masih ada di halaman ini. Masuk dengan akun pengajarmu di tab baru, lalu kembali ke sini dan lanjutkan menyimpan.' },
      not_teacher: { title: 'Alamat ini tidak bisa menyimpan kuis.', body: 'Tulisanmu masih ada di halaman ini. Kuis hanya bisa disimpan dari laptop yang menjalankan aplikasi Khuizzz.' },
      quiz_changed: { title: 'Kuis ini sudah diubah di jendela lain.', body: 'Tulisanmu masih ada di halaman ini. Simpan sebagai kuis baru supaya keduanya aman, atau buka versi terbaru dan tinggalkan tulisanmu.' },
      quiz_not_found: { title: 'Kuis ini tidak ada lagi. Mungkin sudah dihapus di jendela lain.', body: 'Tulisanmu masih ada di halaman ini. Simpan sebagai kuis baru supaya tidak hilang.' },
      quiz_too_large: { title: 'Kuis ini terlalu besar.', body: 'Pendekkan tulisan yang panjang atau hapus beberapa soal. Semua perubahan disimpan lagi begitu kuisnya cukup kecil.' },
      question_limit: { title: 'Soalnya terlalu banyak.', body: 'Hapus beberapa soal. Semua perubahan disimpan lagi setelah itu.' },
      questions_invalid: { title: 'Ada isi soal yang tidak diterima server.', body: 'Ubah atau hapus soal yang ditandai di daftar. Semua perubahan disimpan lagi setelah itu.' },
      bad_request: { title: 'Server tidak mengenali isi kuis ini.', body: 'Mungkin Khuizzz baru diperbarui. Tulisanmu masih ada di halaman ini. Salin bagian yang penting dulu, lalu muat ulang halaman ini.' },
    } as Record<string, { title: string; body: string }>,
    blockedLong: (n: number) => `Ada tulisan yang terlalu panjang di soal ${n}. Semua perubahan disimpan lagi begitu tulisan itu dipendekkan.`,
    blockedOther: (n: number) => `Ada yang perlu diperbaiki di soal ${n}. Semua perubahan disimpan lagi begitu itu beres.`,
    blockedFirst: (n: number) => `Perbaiki soal ${n} dulu, lalu simpan sebagai kuis baru.`,
    fix: (n: number) => `Perbaiki soal ${n}`,
    tryNow: 'Coba sekarang',
    login: 'Masuk di tab baru',
    goOn: 'Lanjutkan menyimpan',
    asNew: 'Simpan sebagai kuis baru',
    newest: 'Buka versi terbaru',
    opening: 'Membuka…',
    openList: 'Buka Kuis saya di tab baru',
    asNewFailed: 'Kuis baru belum jadi tersimpan. Coba lagi sebentar lagi.',
    asNewLimit: 'Jumlah kuismu sudah mencapai batas. Hapus kuis yang tidak dipakai di tab baru, lalu coba lagi di sini.',
    asNewLogin: 'Sesi masukmu sudah berakhir. Masuk lagi di tab baru, lalu coba lagi di sini.',
    newestFailed: 'Versi terbaru belum bisa dibuka. Tulisanmu tidak berubah. Coba lagi sebentar lagi.',
    asNewDone: (title: string) => `Tulisanmu sekarang ada di kuis baru, “${title}”.`,
    oldKept: 'Kuis yang lama tidak berubah.',
    newestDone: 'Ini versi terbaru dari jendela lain. Kamu bisa lanjut mengubahnya di sini.',
    newestTitle: 'Buka versi terbaru?',
    newestBody: 'Perubahan yang belum tersimpan di halaman ini hilang.',
    newestAction: 'Buang perubahanku',
    leaveTitle: 'Perubahan terakhir belum tersimpan',
    leaveBody: 'Kalau keluar sekarang, perubahan itu hilang.',
    stay: 'Tetap di sini',
    leave: 'Keluar tanpa menyimpan',
    loadFailed: 'Soal kuis ini belum bisa dibuka. Coba lagi sebentar lagi.',
  },

  settings: {
    title: 'Pengaturan kuis',
    short: 'Pengaturan',
    start: 'Halaman awal kuis',
    main: 'Yang sering diubah',
    advanced: 'Lanjutan',
    search: 'Cari pengaturan',
    searchHint: 'Misalnya: peringkat, diskusi, acak',
    nothing: 'Tidak ada pengaturan yang cocok. Coba kata lain.',
    alsoAbove: 'Ada di bagian atas:',
    other: 'Lainnya',
    allDefault: 'Semua masih memakai aturan bawaan.',
    changed: (n: number) => `${n} diubah dari bawaan`,
    warnings: (n: number) => `${n} perlu dilihat`,
    unsaved: (n: number) => `${n} belum tersimpan`,
    reset: 'Kembalikan ke bawaan',
    resetOne: 'Kembalikan',
    resetLabel: (label: string) => `Kembalikan ke bawaan: ${label}`,
    default: (text: string) => (text ? `Diubah. Bawaannya ${text}.` : 'Diubah.'),
    wasReset: (label: string) => `“${label}” kembali ke bawaan.`,
    allReset: 'Semua pengaturan kembali ke bawaan.',
    undo: 'Urungkan',
    on: 'Nyala',
    off: 'Mati',
    notUsed: (label: string, value: string, isSwitch: boolean) => `Tidak dipakai selama “${label}” ${isSwitch ? '' : 'diisi '}${value}.`,
    unknownType: 'Halaman ini belum bisa mengubah pengaturan ini. Muat ulang halaman ini.',
    quote: (text: string) => `“${text}”`,

    level: (n: number) => `Tingkat ${n}`,
    levelLabel: 'Nama',
    levelRemove: (label: string) => `Hapus tingkat ${label}`,
    levelRemoved: (label: string) => (label ? `Tingkat “${label}” dihapus.` : 'Satu tingkat dihapus.'),
    levelAdd: 'Tambah tingkat',
    levelsFull: (max: number) => `Sudah ${max} tingkat, paling banyak.`,
    rangeLater: 'Kapan tingkat ini paling untung dihitung setelah tersimpan.',
    questionOpen: 'Ubah soal',
    questionClose: 'Selesai',

    // A legal choice that weakens the quiz. Never in the way.
    neverBest: (labels: string[]) => `${listing.format(labels.map((l) => `“${l}”`))} tidak pernah menjadi pilihan paling untung, jadi peserta yang cermat tidak akan memilihnya.`,
    guessPays: (label: string, options: number) => `Asal menebak dengan “${label}” sudah paling untung, misalnya di soal dengan ${options} pilihan. Poinnya jadi tidak membedakan yang yakin dari yang menebak.`,

    // Why a value is not stored, beside its field.
    problems: {
      value_invalid: 'Pilihan ini tidak bisa dipakai. Pilih lagi, atau kembalikan ke bawaan.',
      text_missing: 'Isi dulu teksnya.',
      label_missing: 'Beri nama tingkat ini.',
      label_twice: 'Nama ini sudah dipakai tingkat lain.',
      question: 'Lengkapi soal ini dulu. Sampai itu, kuis memakai soal pemanasan yang terakhir tersimpan.',
      setting_unknown: 'Pengaturan ini tidak dikenal server. Muat ulang halaman ini.',
      other: 'Nilai ini belum bisa disimpan. Ubah, atau kembalikan ke bawaan.',
    } as Record<string, string>,
    numberFrom: (min: number, max: number, unit: string) => `Isi angka bulat ${score(min)} sampai ${score(max)}${unit && ` ${unit}`}.`,
    tooLong: (max: number) => `Terlalu panjang. Paling banyak ${max} karakter.`,
    levelsCount: (min: number, max: number) => `Perlu ${min} sampai ${max} tingkat.`,
    above: (label: string) => `Tidak boleh lebih besar dari “${label}”.`,
    below: (label: string) => `Tidak boleh lebih kecil dari “${label}”.`,

    trouble: {
      offline: { title: 'Server Khuizzz tidak menjawab.', body: 'Perubahanmu aman selama halaman ini terbuka. Kamu bisa terus mengubah, dan Khuizzz mencoba lagi sendiri.' },
      failed: { title: 'Server Khuizzz sedang bermasalah.', body: 'Perubahanmu aman selama halaman ini terbuka. Kamu bisa terus mengubah, dan Khuizzz mencoba lagi sendiri.' },
      login_required: { title: 'Sesi masukmu sudah berakhir.', body: 'Perubahanmu masih ada di halaman ini. Masuk lagi di tab baru, lalu kembali ke sini dan lanjutkan menyimpan.' },
      not_host: { title: 'Akun yang sedang masuk belum bisa menyimpan kuis.', body: 'Perubahanmu masih ada di halaman ini. Masuk dengan akun pengajarmu di tab baru, lalu kembali ke sini dan lanjutkan menyimpan.' },
      not_teacher: { title: 'Alamat ini tidak bisa menyimpan kuis.', body: 'Perubahanmu masih ada di halaman ini. Kuis hanya bisa disimpan dari laptop yang menjalankan aplikasi Khuizzz.' },
      quiz_changed: { title: 'Pengaturan kuis ini sudah diubah di jendela lain.', body: 'Perubahanmu masih ada di halaman ini. Simpan sebagai kuis baru dengan soal yang sama supaya keduanya aman, atau buka versi terbaru dan tinggalkan perubahanmu.' },
      quiz_not_found: { title: 'Kuis ini tidak ada lagi. Mungkin sudah dihapus di jendela lain.', body: 'Pengaturanmu masih ada di halaman ini, tetapi soalnya sudah ikut terhapus. Kamu bisa menyimpan pengaturan ini sebagai kuis baru yang masih kosong.' },
      quiz_too_large: { title: 'Ada tulisan yang terlalu panjang.', body: 'Pendekkan tulisan itu. Semua perubahan disimpan lagi setelah itu.' },
      bad_request: { title: 'Server tidak mengenali pengaturan ini.', body: 'Mungkin Khuizzz baru diperbarui. Catat perubahanmu dulu, lalu muat ulang halaman ini.' },
    } as Record<string, { title: string; body: string }>,
    asNewDone: (title: string) => `Pengaturanmu sekarang ada di kuis baru, “${title}”.`,
    asNewEmpty: 'Kuis baru itu belum punya soal.',
    leaveTitle: 'Ada pengaturan yang belum tersimpan',
    leaveBody: 'Nilai yang ditandai tidak bisa dipakai. Kalau keluar sekarang, nilai itu hilang dan kuis memakai yang terakhir tersimpan.',
    loadFailed: 'Pengaturan kuis ini belum bisa dibuka. Coba lagi sebentar lagi.',

    // On the start page.
    summary: (parts: string[], more: number) => `Diubah dari bawaan: ${listing.format(more ? [...parts, `${more} lainnya`] : parts)}.`,
    is: ({ label, value, on, number: n, unit }: ChangedSetting) => {
      const text = on !== undefined ? (on ? 'nyala' : 'mati') : n !== undefined ? [score(n), unit].filter(Boolean).join(' ') : value;
      return text ? `${label} (${text})` : label;
    },
    broken: 'Ada pengaturan kuis ini yang tidak bisa dipakai lagi.',
    fix: 'Perbaiki pengaturan',
  },

  host: {
    notTeacher: 'Halaman pengajar hanya bisa dibuka di laptop yang menjalankan aplikasi Khuizzz.',
    joinInstead: 'Masuk sebagai peserta',
    quizBroken: 'Berkas kuis belum bisa dibaca.',
    listFailed: 'Daftar kuis belum bisa dimuat. Coba lagi sebentar lagi.',
    failed: 'Ruang tunggu belum bisa dibuka. Coba lagi sebentar lagi.',
    offline: 'Server Khuizzz tidak menjawab. Periksa koneksi internetmu, lalu coba lagi.',
    offlineLocal: 'Server Khuizzz tidak menjawab. Pastikan jendela Terminal-nya masih terbuka, lalu coba lagi.',
    retry: 'Coba lagi',
    open: 'Buka ruang tunggu',
    opening: 'Membuka…',
    questions: (n: number) => `${n} soal`,
    withWarmup: 'diawali satu soal pemanasan',
    perQuestion: (s: number | null) => (s === null ? 'Tanpa batas waktu' : `${s} detik per soal`),
    speed: (n: number) => (n === 0 ? 'Menjawab cepat tidak menambah poin.' : `Menjawab cepat menambah sampai ${score(n)} poin.`),
    discussion: 'Kalau kelas terbelah, ajak berdiskusi lalu jawab ulang.',
    levels: 'Poin menurut keyakinan',
    level: 'Keyakinan',
    ifRight: 'Benar',
    ifWrong: 'Salah',
    bestWhen: 'Kapan dipilih',
    joinAt: 'Buka di HP',
    joinAtWifi: 'Buka di HP, lewat Wi-Fi yang sama',
    joinCode: 'Kode',
    scan: 'Kode QR untuk masuk ke kuis',
    joined: (n: number) => `${n} peserta`,
    nobody: 'Nama peserta akan muncul di sini.',
    needPlayers: 'Tunggu paling sedikit satu peserta untuk memulai.',
    lock: 'Kunci ruang',
    unlock: 'Buka kunci',
    start: 'Mulai',
    skipWarmup: 'Lewati pemanasan',
    close: 'Tutup soal',
    addTime: (s: number) => `+${s} detik`,
    discuss: 'Diskusikan',
    revote: 'Jawab ulang',
    reveal: 'Tampilkan hasil',
    next: 'Lanjut',
    resume: 'Lanjutkan',
    pausedBody: 'Server sempat berhenti, tetapi kuis ini tersimpan. Kalau soal atau diskusi sedang berjalan, waktunya diulang dari awal.',
    back: (n: number, of: number) => `${n} dari ${of} peserta sudah tersambung lagi.`,
    finish: 'Lihat hasil akhir',
    players: 'Peserta',
    fullscreen: 'Layar penuh',
    end: 'Akhiri kuis',
    space: 'Spasi',
    controls: 'Kendali kuis',
    answered: 'menjawab',
    closed: 'Waktu menjawab selesai',
    split: 'Jawaban kelas terbelah. Diskusi akan berguna di sini.',
    before: 'Sebelum',
    after: 'Sesudah',
    timeUp: 'Waktu diskusi habis',
    answers: 'jawaban',
    hiddenAnswer: 'Jawaban benar belum ditampilkan.',
    leaderboard: 'Papan peringkat',
    done: 'Kuis selesai',
    thanks: 'Terima kasih sudah ikut. Hasilmu ada di HP masing-masing.',
    key: 'Kunci jawaban',
    again: 'Kembali ke Kuis saya',
    hasAnswered: 'Sudah menjawab',
    connected: 'Terhubung',
    away: 'Terputus',
    remove: 'Keluarkan',
    closeDialog: 'Tutup',
    cancel: 'Batal',
    removeTitle: (name: string) => `Keluarkan ${name}?`,
    removeBody: 'Jawaban dan poinnya ikut terhapus.',
    closeRoom: 'Tutup ruang',
    closeRoomTitle: 'Tutup ruang tunggu ini?',
    closeRoomBody: 'Kuis di ruang ini batal dan kodenya tidak berlaku lagi.',
    endTitle: 'Akhiri kuis sekarang?',
    endBody: 'Hasil akhir langsung tampil. Soal yang belum dibahas tidak dihitung.',
  },
};
