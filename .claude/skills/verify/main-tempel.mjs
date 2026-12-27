#!/usr/bin/env node
// Mencoba "Tempel dari AI" di editor soal, di aplikasi dan server aslinya. Server harus sudah menyala.
//   PW=<folder playwright-core> node main-tempel.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: perintah disalin (juga bila browser menolak), jawaban yang rusak memberi pesan tanpa menghapus tempelan, soal yang salah ditandai dan
// diperbaiki di tempat, rumus yang kehilangan garis miring, tidak ada yang tersimpan sebelum tombol tambah, soal ditambahkan di akhir lewat simpan otomatis,
// sisa soal yang belum benar, jawaban lanjutan dan jawaban yang dibetulkan, tanda kutip yang meragukan, peringatan saat keluar dari editor, batas jumlah soal, jawaban terpotong, tidak ada HTML yang jalan, fokus, Escape, tombol kembali, ukuran tombol, lebar layar,
// dan isi jendela yang hilang dari halaman sesudah keluar akun, berganti akun, atau sesi habis. Jawaban /api/me dan 401 ditirukan di jaringan.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argumen, chrome } from './chrome.mjs';
if (!process.env.PW) { console.error('Isi PW dengan folder tempat playwright-core dipasang.'); process.exit(2); }
const { chromium } = createRequire(resolve(process.env.PW) + '/')('playwright-core');
const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : join(process.env.PW, 'out');
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://localhost:3109';
const browser = await chromium.launch({ executablePath: chrome(), args: argumen });
const problems = [];
let passed = 0;
const is = (name, got, want = true) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  good ? passed++ : problems.push(name);
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function soon(read, want) {
  for (const end = Date.now() + 2000; ; await sleep(50)) {
    const got = await read();
    if (JSON.stringify(got) === JSON.stringify(want) || Date.now() > end) return got;
  }
}

const q = (text, options, correct, explanation = '') => ({ type: 'multiple_choice', text, options, correct, explanation });
const good = [
  q('Berapa turunan $x^2 + \\frac{1}{x}$?', ['$2x - \\frac{1}{x^2}$', '$2x + \\frac{1}{x^2}$', '$x - 1$', '$2x$'], 1, 'Turunkan setiap suku: $\\frac{d}{dx}x^2 = 2x$.'),
  q('Apa yang dicetak program ini?\n```python\nfor i in range(2):\n    print(i)\n```', ['`0 1`', '`1 2`'], 1, '`range(2)` mulai dari 0.'),
  { type: 'true_false', text: 'Matahari adalah planet.', options: ['Benar', 'Salah'], correct: 2, explanation: 'Matahari adalah bintang.' },
];
const wrong = q('Apa ibu kota Australia?', ['Sydney', 'Canberra', 'Melbourne'], 7, 'Canberra dipilih sebagai jalan tengah.');
const wrap = (...all) => `Tentu! Berikut soalnya:\n\n\`\`\`json\n${JSON.stringify({ questions: all }, null, 2)}\n\`\`\`\n\nSemoga membantu [ya]!`;
/** Seperti AI yang lupa menggandakan garis miring. */
const undoubled = (one) => JSON.stringify(one).replaceAll('\\\\', '\\');

const made = [], contexts = {};
async function context(kind) {
  return (contexts[kind] ??= await browser.newContext({
    locale: 'id-ID', deviceScaleFactor: 2, colorScheme: kind === 'gelap' ? 'dark' : 'light',
    ...(kind === 'phone' ? { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true } : { viewport: kind !== 'laptop' ? { width: 800, height: 1100 } : { width: 1280, height: 860 } }),
  }));
}
const api = (await context('laptop')).request;
await contexts.laptop.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
async function send(method, path, data) {
  const res = await api.fetch(base + path, { method, data });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
}
async function newQuiz(name, questions = []) {
  const { id } = await send('POST', '/api/quizzes', { title: name });
  made.push(id);
  const { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  if (questions.length) await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions });
  return id;
}
const stored = async (id) => (await send('GET', `/api/quizzes/${id}/questions`)).questions;

async function screen(id, kind = 'laptop', before = async () => {}) {
  const page = await (await context(kind)).newPage();
  const t = { page, puts: 0, dialogs: [], expected: false, refuse: false };
  page.on('pageerror', (e) => problems.push(`${kind}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !(t.expected && /Failed to load resource/.test(m.text())) && problems.push(`${kind}: ${m.text()}`));
  page.on('dialog', (d) => { t.dialogs.push(d.type()); void d.accept(); });
  await page.route('**/api/quizzes/*/questions', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    t.puts++;
    return t.refuse ? route.fulfill({ status: 401, json: { error: 'login_required' } }) : route.fallback();
  });
  t.button = (name) => page.getByRole('button', { name, exact: true });
  /** Selama jendela tempel terbuka, tombol halaman di belakangnya tidak dipakai. */
  t.click = async (name) => ((await page.locator('dialog [data-paste]').count()) ? page.getByRole('dialog').getByRole('button', { name, exact: true }) : t.button(name)).click();
  t.see = (text) => page.getByText(text).first().waitFor({ timeout: 5000 });
  t.has = (text) => page.getByText(text).first().isVisible();
  t.focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.textContent);
  t.saved = () => page.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 });
  t.rows = () => page.locator('ol .line-clamp-2').count();
  t.window = () => page.locator('[data-paste]').count();
  t.card = (n) => page.locator(`[data-question="${n}"]`);
  t.main = () => page.locator('#paste-add').innerText().then((s) => s.trim());
  t.paste = async (text) => { await page.locator('#paste-answer').fill(text); await t.click('Periksa soal'); };
  t.shot = (name) => page.screenshot({ path: join(out, `tempel-${name}.png`) });
  /** Yang lebih lebar dari layar, dan tombol yang terlalu kecil untuk jari. */
  t.layout = () => page.evaluate(() => {
    const box = document.querySelector('[data-paste]');
    const wide = [...box.querySelectorAll('*')].filter((e) => !e.closest('.rich-fit, .sr-only') && e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.tagName);
    const small = [...box.querySelectorAll('button, summary, label:has(input)')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).map((e) => e.textContent);
    return { wide, small };
  });
  await before(page);
  await page.goto(`${base}/host?edit=${id}`);
  await page.locator('h1').first().waitFor();
  await sleep(200);
  return t;
}
async function run(name, work) {
  console.log(`-- ${name}`);
  try { await work(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log('FAIL', name, e.message.split('\n').slice(0, 6).join('\n')); }
}
const fine = { wide: [], small: [] };

await run('Dari perintah sampai tersimpan, di laptop', async () => {
  const id = await newQuiz('Kuis dari AI', [q('Soal lama', ['a', 'b'], 1)]), t = await screen(id);
  await t.shot('laptop-editor');
  await t.click('Tempel dari AI');
  await t.see('1. Salin perintah untuk AI');
  await t.page.getByLabel('Soal tentang apa?').fill('10 soal turunan untuk kelas 11');
  await t.click('Salin perintah');
  await t.see('Tersalin.');
  const prompt = await t.page.evaluate(() => navigator.clipboard.readText());
  is('the prompt has the request, the limits of the server, and the rule about backslashes', ['Permintaan saya: 10 soal turunan', 'dihitung dari 1', '2 sampai 6 pilihan', '2.000 karakter', 'Paling banyak 99 soal', '$\\\\frac{1}{2}$'].filter((x) => !prompt.includes(x)), []);
  await t.page.locator('#paste-topic').fill('10 soal turunan untuk kelas 12');
  is('another request is not called copied', await t.has('Tersalin.'), false);
  is('layout of the first step', await t.layout(), fine);

  for (const [text, message] of [['', 'Belum ada yang ditempel.'], ['Maaf, tidak bisa.', 'Tidak ada soal di teks ini.'], ['{"questions": [{"text": Satu, "options": []}]}', 'Format jawaban ini rusak'], ['{"questions": [{"text": "Satu', 'Jawaban AI terpotong']]) {
    await t.paste(text);
    await t.see(message);
    is(`"${message}" keeps the text and the focus`, [await t.page.locator('#paste-answer').inputValue(), await soon(t.focus, 'paste-answer')], [text, 'paste-answer']);
  }
  await t.page.locator('#paste-answer').fill(wrap(...good, wrong));
  await t.shot('laptop-perintah');
  await t.click('Periksa soal');
  is('the review has the focus', await soon(t.focus, 'paste-review'), 'paste-review');
  await t.card(1).locator('.katex').first().waitFor();
  is('formulas and code are shown', [await t.card(1).locator('.katex-error').count(), await t.card(2).locator('pre, code').first().isVisible()], [0, true]);
  is('the correct answer is marked with a word', await t.card(3).locator('li', { hasText: 'Jawaban benar' }).innerText().then((s) => s.replace(/\s+/g, ' ')), 'B Salah Jawaban benar');
  is('the wrong one says why and does not count', [await t.card(4).getByText('Perlu diperbaiki: jawaban benar').isVisible(), await t.main(), await t.has('1 soal perlu diperbaiki dulu')], [true, 'Tambahkan 3 soal', true]);
  await sleep(300);
  is('layout of the review', await t.layout(), fine);
  await t.card(4).scrollIntoViewIfNeeded();
  await t.shot('laptop-periksa');
  await sleep(2500);
  is('nothing is saved yet', [t.puts, (await stored(id)).length], [0, 1]);

  // Soal yang terbuka di belakang jendela punya kolom yang sama namanya.
  await t.click('Perbaiki, soal 4');
  is('the form has the focus', await soon(t.focus, 'paste-text'), 'paste-text');
  await t.card(4).getByLabel('Pilihan B jawaban yang benar').check();
  is('the question behind the window keeps its mark', await t.page.locator('#q-correct-1').isChecked());
  await t.click('Tambah pilihan');
  is('a new option gets the focus in this form', await soon(t.focus, 'paste-option-4'), 'paste-option-4');
  await t.click('Hapus pilihan D');
  await t.click('Selesai mengubah');
  is('now it counts too', [await t.main(), await soon(t.focus, 'paste-edit-4')], ['Tambahkan 4 soal', 'paste-edit-4']);
  await t.card(2).getByRole('checkbox').uncheck();
  is('a question can be left out', [await t.main(), await t.has('1 soal tidak ikut.')], ['Tambahkan 3 soal', true]);

  await t.page.keyboard.press('Escape');
  is('Escape closes it', await soon(t.window, 0), 0);
  await t.click('Tempel dari AI');
  is('and loses nothing', await t.main(), 'Tambahkan 3 soal');
  await t.click('Kembali');
  is('back to the text, which is still there', (await t.page.locator('#paste-answer').inputValue()).length > 500);
  await t.click('Periksa soal');
  is('and the changes too', await t.main(), 'Tambahkan 3 soal');
  await t.page.locator('#paste-add').click();
  await t.see('3 soal dari AI ditambahkan sebagai soal 2 sampai 4.');
  is('the first new one is open', [await t.window(), await t.rows(), await t.page.locator('#q-text').inputValue()], [0, 4, good[0].text]);
  is('and has the focus in the list', await soon(() => t.page.evaluate(() => document.activeElement.id.startsWith('row-'))), true);
  await sleep(300);
  await t.saved();
  is('saved at the end, whole, in one save', [(await stored(id)).slice(1), t.puts], [[good[0], good[2], { ...wrong, correct: 2 }], 1]);
  await t.click('Tempel dari AI');
  is('the window is empty again', await t.page.locator('#paste-answer').inputValue(), '');
  await t.page.close();
  is('nothing to warn about', t.dialogs, []);
});

await run('Di HP', async () => {
  const id = await newQuiz('Kuis HP'), t = await screen(id, 'phone');
  await t.shot('hp-kosong');
  await t.page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('ditolak')); });
  await t.click('Tempel dari AI');
  await t.shot('hp-perintah');
  await t.click('Salin perintah');
  await t.see('Browser tidak mengizinkan salin otomatis.');
  is('refused: the whole prompt is selected', await soon(() => t.page.evaluate(() => { const e = document.activeElement; return e.readOnly === true && e.selectionEnd - e.selectionStart === e.value.length && e.value.length > 500; }), true));
  is('layout of the first step', await t.layout(), fine);
  await t.shot('hp-salin-ditolak');
  await t.paste(wrap(wrong, ...good));
  await t.card(2).locator('.katex').first().waitFor();
  await sleep(300);
  is('layout of the review', await t.layout(), fine);
  await t.shot('hp-periksa');
  await t.click('Perbaiki, soal 1');
  await sleep(200);
  is('layout of the form', await t.layout(), fine);
  await t.shot('hp-perbaiki');
  await t.page.goBack();
  is('the back button closes only the window', [await soon(t.window, 0), new URL(t.page.url()).search], [0, `?edit=${id}`]);
  await t.click('Tempel dari AI');
  await t.click('Selesai mengubah');
  await t.page.locator('#paste-add').click();
  await t.see('3 soal dari AI ditambahkan sebagai soal 1 sampai 3. 1 soal lagi menunggu diperbaiki');
  is('the list shows them', await t.rows(), 3);
  await t.saved();
  await t.click('Tempel dari AI');
  is('the one that is left waits', [await t.page.locator('[data-question]').count(), await t.main()], [1, 'Tambahkan soal']);
  await t.click('Kembali');
  await t.paste(wrap(q('Lanjutan', ['a', 'b'], 1)));
  is('a next answer comes behind it', [await t.card(1).innerText().then((s) => s.includes('Australia')), await t.card(2).innerText().then((s) => s.includes('Lanjutan')), await t.main()], [true, true, 'Tambahkan 1 soal']);
  await t.click('Perbaiki, soal 1');
  await t.card(1).getByLabel('Pilihan B jawaban yang benar').check();
  await t.page.locator('#paste-add').click();
  await t.see('2 soal dari AI ditambahkan sebagai soal 4 sampai 5.');
  await t.page.locator('ol button').last().click();
  await t.see('Soal 5 dari 5');
  await t.page.goBack();
  is('the back button still returns to the list', await soon(() => t.page.locator('ol').isVisible(), true));
  await t.saved();
  is('all five are saved', (await stored(id)).map((x) => x.correct), [1, 1, 2, 2, 1]);
  await t.page.close();
});

await run('Rumus tanpa garis miring ganda, terpotong, dan HTML', async () => {
  const id = await newQuiz('Rusak'), t = await screen(id);
  await t.click('Tempel dari AI');
  const evil = q('<img src=x onerror="window.kena=1"><b>tebal</b>', ['<script>window.kena=1</script>', '$\\href{javascript:window.kena=1}{x}$'], 1);
  await t.paste(`{"questions": [${undoubled(good[0])}, ${undoubled(q('$\\theta \\neq \\beta$ dan $\\sin x$', ['$\\frac{1}{2}$', 'b'], 1))}, ${JSON.stringify(good[1])}, ${JSON.stringify(evil)}, {"text": "terpo`);
  await t.see('Jawaban AI terpotong. 4 soal yang utuh ada di bawah');
  is('damaged formulas are named and do not count', [await t.card(2).getByText('Ada rumus yang kehilangan garis miring terbalik').innerText(), await t.main()],
    ['Ada rumus yang kehilangan garis miring terbalik: \\theta, \\neq, \\beta, dan \\frac.', 'Tambahkan 2 soal']);
  await t.shot('laptop-rumus-rusak');
  await t.click('Biarkan apa adanya, soal 1');
  is('the teacher may say that it is right', await t.main(), 'Tambahkan 3 soal');
  await t.click('Perbaiki rumusnya, soal 2');
  is('repaired', [await t.main(), await soon(() => t.card(2).locator('.katex').count(), 3)], ['Tambahkan 4 soal', 3]);
  is('HTML is only text', [await t.has('<b>tebal</b>'), await t.page.evaluate(() => [window.kena, document.querySelectorAll('[data-paste] img, [data-paste] a').length])], [true, [null, 0]]);
  is('a formula that cannot be shown is a warning, not a block', await t.card(4).getByText('Rumus ini tidak bisa ditampilkan').isVisible());
  await t.card(1).getByRole('checkbox').uncheck();
  await t.page.locator('#paste-add').click();
  await t.see('3 soal dari AI ditambahkan');
  await t.saved();
  is('saved with the repaired formulas, and the lines of the code', (await stored(id)).slice(0, 2).map((x) => x.text), ['$\\theta \\neq \\beta$ dan $\\sin x$', good[1].text]);
  await t.page.close();
});

await run('Jawaban lanjutan, teks yang dibetulkan, tanda kutip, dan keluar dari editor', async () => {
  const id = await newQuiz('Lanjutan'), t = await screen(id);
  const p = (n) => q(`Pertanyaan ${n}`, [`${n} a`, `${n} b`], 1);
  const cards = () => t.page.locator('[data-question]').evaluateAll((all) => all.map((e) => /Pertanyaan \d( diubah| baru)?/.exec(e.innerText)?.[0]));
  const again = async (text) => { await t.click('Kembali'); await t.paste(text); await t.page.locator('#paste-review').waitFor(); };
  const cut = `{"questions": [${JSON.stringify(p(1))}, ${JSON.stringify(p(2))}, {"text": "Perta`;
  await t.click('Tempel dari AI');
  await t.paste(cut);
  is('says what to do next', await t.has('Sesudah itu tekan Kembali, ganti isi kotaknya'));
  await t.click('Ubah, soal 1');
  await t.page.locator('#paste-text').fill('Pertanyaan 1 diubah');
  await t.click('Selesai mengubah');
  await t.click('Kembali');
  is('the first step says that they stay', await t.has('2 soal dari jawaban sebelumnya tetap ada.'));
  await t.click('Periksa soal');
  is('the same text repeats nothing', await cards(), ['Pertanyaan 1 diubah', 'Pertanyaan 2']);
  await again('');
  is('an empty box leads back to them', await cards(), ['Pertanyaan 1 diubah', 'Pertanyaan 2']);
  await again(wrap(p(3), p(4)));
  is('the rest comes behind them, with the change', [await cards(), await t.main()], [['Pertanyaan 1 diubah', 'Pertanyaan 2', 'Pertanyaan 3', 'Pertanyaan 4'], 'Tambahkan 4 soal']);
  const rightOnes = () => t.page.locator('[data-question]').evaluateAll((all) => all.map((e) => [...e.querySelectorAll('li')].findIndex((o) => o.innerText.includes('Jawaban benar')) + 1));
  await t.card(4).getByRole('checkbox').uncheck();
  await again(wrap(...[1, 2, 3, 4].map((n) => ({ ...p(n), correct: 2 }))));
  is('a corrected answer replaces its questions, not the changed one', [await cards(), await rightOnes(), await t.card(4).getByRole('checkbox').isChecked()], [['Pertanyaan 1 diubah', 'Pertanyaan 2', 'Pertanyaan 3', 'Pertanyaan 4'], [1, 2, 2, 2], false]);
  is('and says so', [await t.has('3 soal diganti dengan versi baru'), await t.has('1 soal punya versi baru di teks ini, tetapi sudah kamu ubah')], [true, true]);
  await t.card(4).getByRole('checkbox').check();
  is('layout with those notices', await t.layout(), fine);
  await t.shot('laptop-lanjutan');

  await again(`[{"text": "Pertanyaan 5", "options": ["print("a", "b")", "print("a")", "print(a)"], "correct": 2}]`);
  is('unescaped quotes: it waits', [await t.card(5).getByText('AI lupa menandai tanda kutip').isVisible(), await t.main()], [true, 'Tambahkan 4 soal']);
  is('layout with that notice', await t.layout(), fine);
  await t.card(5).scrollIntoViewIfNeeded();
  await t.shot('laptop-tanda-kutip');
  await t.click('Sudah cocok, soal 5');
  is('until the teacher has checked it', [await t.main(), await soon(t.focus, 'paste-edit-5')], ['Tambahkan 5 soal', 'paste-edit-5']);
  await again('[{"text": "Pertanyaan 6", "options": ["s.split(",")", "s.split()", "s.join()"], "correct": 2}]');
  is('an option split in two waits too', [await t.card(6).getByText('AI lupa menandai tanda kutip').isVisible(), await t.main()], [true, 'Tambahkan 5 soal']);
  await t.card(6).getByRole('checkbox').uncheck();
  await again(wrap(wrong));
  await t.page.locator('#paste-add').click();
  await t.see('5 soal dari AI ditambahkan sebagai soal 1 sampai 5. 1 soal lagi menunggu diperbaiki');
  await t.saved();

  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.see('Masih ada soal dari AI yang belum ditambahkan');
  await t.shot('laptop-keluar');
  await t.click('Tetap di sini');
  is('leaving asks first', [new URL(t.page.url()).search, t.dialogs], [`?edit=${id}`, []]);
  await t.page.reload();
  is('so does a reload', t.dialogs, ['beforeunload']);
  await t.page.locator('h1').first().waitFor();
  t.dialogs.length = 0;
  await t.click('Tempel dari AI');
  await t.paste(wrap(wrong));
  await t.click('Tutup');
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  is('the quiz is saved, so the button does not say otherwise', await t.button('Keluar tanpa menyimpan').count(), 0);
  await t.click('Keluar saja');
  await t.page.waitForURL((url) => !url.search.includes('edit'));
  is('and leaves without asking twice', t.dialogs, []);
  await t.page.goto(`${base}/host?edit=${id}`);
  await t.click('Tempel dari AI');
  await t.paste(wrap(p(7)));
  await t.card(1).getByRole('checkbox').uncheck();
  await t.click('Tutup');
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.page.waitForURL((url) => !url.search.includes('edit'));
  is('a question that is left out does not ask', t.dialogs, []);
  await t.page.goto(`${base}/host?edit=${id}`);
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.page.waitForURL((url) => !url.search.includes('edit'));
  is('nothing waits, nothing asks', t.dialogs, []);
  await t.page.close();
});

await run('Muat ulang di jendela tempel, di HP', async () => {
  const id = await newQuiz('Muat ulang', [q('Satu', ['a', 'b'], 1)]), t = await screen(id, 'phone');
  await t.click('Tempel dari AI');
  await t.page.reload();
  await t.page.locator('h1').first().waitFor();
  is('the window is still open', await soon(t.window, 1), 1);
  await t.click('Tutup');
  is('and closes', await soon(t.window, 0), 0);
  await sleep(200);
  await t.page.locator('ol button').first().click();
  await t.see('Soal 1 dari 1');
  await t.click('Semua soal');
  is('back from a question is the list, not the window', [await soon(() => t.page.locator('ol').isVisible(), true), await t.window()], [true, 0]);
  await t.click('Tempel dari AI');
  await t.page.reload();
  await t.see('1. Salin perintah untuk AI');
  await t.page.goBack();
  is('the back button closes it after a reload too', [await soon(t.window, 0), new URL(t.page.url()).search, await t.page.locator('ol').isVisible()], [0, `?edit=${id}`, true]);
  await t.page.close();
});

await run('Perintahnya sendiri, huruf untuk benar atau salah, dan jenis yang aneh', async () => {
  const id = await newQuiz('Aneh'), t = await screen(id, 'phone');
  await t.click('Tempel dari AI');
  const prompt = await t.page.getByLabel('Perintah untuk AI', { exact: true }).inputValue();
  await t.paste(prompt);
  await t.see('Ini perintahnya, bukan jawaban AI.');
  is('the prompt itself has no questions', await t.page.locator('[data-question]').count(), 0);
  await t.shot('hp-perintah-ditempel');
  const letter = { type: 'true_false', text: 'Air mendidih pada 100 °C.', options: ['Benar', 'Salah'], correct: 'B', explanation: '' };
  await t.paste(`${prompt}\n${wrap(good[2], letter, { ...good[2], text: 'x', type: '__proto__' }, { ...good[2], text: 'y', type: 'constructor' })}`);
  await t.see('2 soal contoh dari perintahnya tidak diambil.');
  is('only what is sure can be added', [await t.page.locator('[data-question]').count(), await t.main()], [4, 'Tambahkan 1 soal']);
  is('the letter B is not guessed', await t.card(2).getByText('jawaban benar').first().isVisible());
  is('layout with that notice', await t.layout(), fine);
  await t.shot('hp-contoh');
  await t.page.close();
});

await run('Jawaban yang menghitung dari 0', async () => {
  const id = await newQuiz('Dari nol'), t = await screen(id);
  await t.click('Tempel dari AI');
  await t.paste(wrap(q('Nol', ['a', 'b'], 0), q('Satu', ['a', 'b'], 1)));
  await t.click('Kembali');
  await t.paste(wrap(q('Lanjutan', ['a', 'b'], 1)));
  await t.page.locator('#paste-review').waitFor();
  is('the notice about counting from 0 stays after a continuation', await t.has('AI mungkin menghitung nomor jawaban dari 0'));
  await t.page.close();
});

await run('Mode gelap', async () => {
  const id = await newQuiz('Gelap', [q('Soal lama', ['a', 'b'], 1)]), t = await screen(id, 'gelap');
  await t.shot('gelap-editor');
  await t.click('Tempel dari AI');
  await t.paste(wrap(wrong, ...good));
  await t.card(2).locator('.katex').first().waitFor();
  await sleep(300);
  await t.shot('gelap-periksa');
  await t.page.close();
});

await run('Batas jumlah soal', async () => {
  const id = await newQuiz('Hampir penuh', Array.from({ length: 98 }, (_, i) => q(`Lama ${i}`, ['a', 'b'], 1))), t = await screen(id, 'tablet');
  await t.click('Tempel dari AI');
  await t.paste(wrap(...good));
  is('says it before adding', [await t.has('Kuis ini hanya muat 2 soal lagi. Hilangkan centang 1 soal dulu.'), await t.page.locator('#paste-add').getAttribute('aria-disabled')], [true, 'true']);
  is('layout on a tablet', await t.layout(), fine);
  await t.page.locator('#paste-add').click({ force: true });
  is('and adds nothing', await t.window(), 1);
  await t.card(1).getByRole('checkbox').uncheck();
  await t.page.locator('#paste-add').click();
  await t.see('Sudah 100 soal, paling banyak untuk satu kuis.');
  is('a full quiz does not offer it', await t.button('Tempel dari AI').count(), 0);
  await t.saved();
  is('all 100 are saved', (await stored(id)).length, 100);
  await t.page.close();
});

await run('Kuis penuh, dan masih ada soal yang menunggu', async () => {
  const id = await newQuiz('Penuh', Array.from({ length: 99 }, (_, i) => q(`Lama ${i}`, ['a', 'b'], 1))), t = await screen(id);
  await t.click('Tempel dari AI');
  await t.paste(wrap(good[2], wrong));
  await t.page.locator('#paste-add').click();
  await t.see('Sudah 100 soal, paling banyak untuk satu kuis.');
  is('the way to the waiting one stays', await t.button('Tempel dari AI').count(), 1);
  await t.button('Tempel dari AI').scrollIntoViewIfNeeded();
  await t.shot('laptop-penuh');
  await t.click('Tempel dari AI');
  is('and it is there', await t.card(1).innerText().then((s) => s.includes('Australia')));
  await t.card(1).getByRole('checkbox').uncheck();
  await t.click('Tutup');
  is('once nothing waits, it goes', await soon(() => t.button('Tempel dari AI').count(), 0), 0);
  await t.page.close();
});

await run('Keluar akun, akun lain, dan sesi habis', async () => {
  const id = await newQuiz('Rahasia', [q('Soal lama', ['a', 'b'], 1)]);
  const user = (email) => ({ login: true, user: { email, name: email, role: 'admin' }, may_host: true });
  let me = user('ani');
  const t = await screen(id, 'laptop', (page) => page.route('**/api/me', (route) => route.fulfill({ json: me })));
  const event = (e) => t.page.evaluate((n) => void window.dispatchEvent(new PageTransitionEvent(n, { persisted: true })), e);
  const back = async () => { await event('pagehide'); await event('pageshow'); };
  /** Semua yang masih ada di halaman, juga yang tersembunyi dan isi kolomnya. */
  const traces = () => t.page.evaluate(() => (document.documentElement.outerHTML + [...document.querySelectorAll('textarea')].map((x) => x.value).join()).includes('Australia'));
  await t.click('Tempel dari AI');
  await t.paste(wrap(good[0], wrong));
  await t.click('Perbaiki, soal 2');
  await t.card(2).getByLabel('Pilihan B jawaban yang benar').check();
  me = { login: true };
  await back();
  await t.see('Masuk lagi untuk membuka halaman ini');
  is('after logging out nothing of it is on the page', [await traces(), await t.window()], [false, 0]);
  me = user('ani');
  await t.click('Sudah masuk, lanjutkan');
  is('the same teacher finds it as it was', [await soon(t.main, 'Tambahkan 2 soal'), await t.card(2).getByLabel('Pilihan B jawaban yang benar').isChecked()], ['Tambahkan 2 soal', true]);

  // Sesi habis saat simpan otomatis, sementara jendela tempel terbuka.
  await t.click('Tutup');
  t.expected = t.refuse = true;
  await t.page.locator('#q-explanation').fill('Baru');
  await t.click('Tempel dari AI');
  await t.see('Sesi masukmu sudah berakhir.');
  is('an ended login hides it too', [await soon(t.window, 0), await traces()], [0, false]);
  t.refuse = false;
  await t.click('Lanjutkan menyimpan');
  is('and it is back once saving works', await soon(t.window, 1), 1);

  me = user('budi');
  const puts = t.puts;
  await back();
  // Riwayat browser masih di jendela tempel, jadi jendelanya terbuka lagi, tetapi kosong. (Di server asli, kuis ini tidak terbuka untuk pengajar lain.)
  await t.page.getByLabel('Jawaban AI', { exact: true }).waitFor();
  is('another teacher finds nothing', [await t.page.locator('#paste-answer').inputValue(), await t.page.locator('#paste-topic').inputValue(), await t.page.locator('[data-question]').count(), await traces()], ['', '', 0, false]);
  await sleep(2500);
  is('and nothing of it was saved', [t.puts - puts, (await stored(id)).length], [0, 1]);
  await t.page.close();
});

for (const id of new Set(made)) await api.fetch(`${base}/api/quizzes/${id}`, { method: 'DELETE' });
await browser.close();
console.log(passed, 'ok');
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
