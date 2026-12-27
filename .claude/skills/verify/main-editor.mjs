#!/usr/bin/env node
// Mencoba editor soal di aplikasi dan server aslinya, dengan ketikan, klik, sentuhan, dan tombol kembali. Server harus sudah menyala.
//   PW=<folder playwright-core> node main-editor.mjs [--out DIR] [--tanpa-kontrak]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: buat kuis lalu menulis, simpan otomatis dan jedanya, urungkan, urutan, jawaban benar yang dihapus, kuis diubah atau dihapus di jendela
// lain, simpan sebagai kuis baru, putus koneksi, sesi habis, jawaban server hilang, tombol kembali HP, ukuran tombol, dan jawaban benar tidak
// tersimpan di browser atau diminta di luar editor, dua jari di pegangan geser, kuis yang sedang berjalan tidak diambil alih, tombol kembali saat putus, macet,
// keluar akun, atau berganti akun, pemberitahuan "Kembalikan" yang tidak menutupi apa pun, pratinjau HP, dan gambar soal. Galat server yang sulit dibuat sungguhan (401, 413, 503) ditirukan di jaringan.
// --tanpa-kontrak melewati pemeriksaan bertanda [kontrak], yang butuh "unfinished", "issues", dan "quiz_unfinished" dari server.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argumen, chrome } from './chrome.mjs';
if (!process.env.PW) { console.error('Isi PW dengan folder tempat playwright-core dipasang.'); process.exit(2); }
const { chromium } = createRequire(resolve(process.env.PW) + '/')('playwright-core');
const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : join(process.env.PW, 'out'), contract = !process.argv.includes('--tanpa-kontrak');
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
/** Di Mac, tombol End hanya menggulir dan tidak memindahkan kursor. */
const lineEnd = process.platform === 'darwin' ? 'Meta+ArrowRight' : 'End';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Aplikasi memindahkan fokus dan menggulir sesudah klik, lewat setTimeout. Membaca sampai cocok, paling lama 2 detik; hasil terakhir dikembalikan untuk diperiksa. */
async function soon(read, want) {
  for (const end = Date.now() + 2000; ; await sleep(50)) {
    const got = await read();
    if (JSON.stringify(got) === JSON.stringify(want) || Date.now() > end) return got;
  }
}

const q = (text, options, correct, more = {}) => ({ type: 'multiple_choice', text, options, correct, explanation: '', ...more });
const complete = [
  q('Rata-rata quicksort?', ['O(n²)', 'O(n log n)', 'O(log n)', 'O(n)'], 2, { explanation: 'Sekitar log n tingkat.' }),
  q('Binary search pada larik acak?', ['Benar', 'Salah'], 2, { type: 'true_false', settings: { time_limit: 20 } }),
  q('Struktur data untuk undo?', ['Antrean', 'Tumpukan', 'Pohon'], 2),
  q('Mana yang pasti lebih cepat?', ['O(n)', 'O(n²)', 'Tidak pasti'], 3, { settings: { 'points.multiplier': 2 } }),
  q('Perbandingan paling banyak?', ['10', '100'], 1),
];
const unfinished = complete.map((one, i) => (i === 2 ? { ...one, correct: 0 } : i === 4 ? { ...one, text: '', options: ['10', ''] } : one));

const made = [];
const stamp = Date.now();
const contexts = {};
/** Satu browser untuk laptop dan satu untuk HP; layar baru untuk setiap keadaan. */
async function context(kind, dark = false) {
  return (contexts[kind + dark] ??= await browser.newContext({
    locale: 'id-ID', colorScheme: dark ? 'dark' : 'light',
    ...(kind === 'phone' ? { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } }),
  }));
}
const api = (await context('laptop')).request;
async function send(method, path, data) {
  const res = await api.fetch(base + path, { method, data });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
}
async function newQuiz(name, questions) {
  const { id } = await send('POST', '/api/quizzes', { title: `${name} ${stamp}` });
  made.push(id);
  const { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  if (questions.length) await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions });
  return id;
}
const stored = async (id) => (await send('GET', `/api/quizzes/${id}/questions`)).questions;

/** answer: menggantikan jawaban server untuk PUT. "putus" tidak sampai, "hilang" sampai tetapi jawabannya hilang, angka+kode menolak. */
async function screen(id, kind = 'laptop', dark = false) {
  const page = await (await context(kind, dark)).newPage();
  const t = { page, puts: [], asked: [], dialogs: [], expected: false, answer: null };
  page.on('pageerror', (e) => problems.push(`${kind}: ${e.message}`));
  // Permintaan yang sengaja digagalkan ditulis Chrome di konsol; galat lain tidak boleh ada.
  page.on('console', (m) => m.type() === 'error' && !(t.expected && /Failed to load resource/.test(m.text())) && problems.push(`${kind}: ${m.text()}`));
  page.on('dialog', (d) => { t.dialogs.push(d.type()); void d.accept(); });
  page.on('request', (r) => r.url().includes('/api/') && t.asked.push(`${r.method()} ${new URL(r.url()).pathname}`));
  await page.route('**/api/quizzes/*/questions', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    t.puts.push({ at: performance.now(), ...route.request().postDataJSON() });
    if (!t.answer) return route.fallback();
    t.expected = true;
    if (t.answer === 'putus') return route.abort('internetdisconnected');
    if (t.answer === 'hilang') { await route.fetch(); return route.abort('connectionreset'); }
    if (t.answer.wait) { await sleep(t.answer.wait); return route.fallback(); }
    return route.fulfill({ status: t.answer.status, json: t.answer.body });
  });
  t.button = (name) => page.getByRole('button', { name, exact: true });
  t.click = (name) => t.button(name).click();
  t.has = (text) => page.getByText(text).first().isVisible();
  t.see = (text, timeout = 5000) => page.getByText(text).first().waitFor({ timeout });
  t.focus = () => page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.textContent);
  t.status = () => page.locator('header:not([data-preview] *)').last().innerText().then((s) => s.split('\n').at(-1).trim());
  t.saved = (timeout = 12_000) => page.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout });
  t.rows = () => page.locator('ol .line-clamp-2').allTextContents();
  t.checked = () => page.evaluate(() => { const e = document.querySelector('[name=q-correct]:checked'); return e ? document.getElementById(e.id.replace('correct', 'option')).value : null; });
  t.value = (id) => page.locator(`#${id}`).inputValue();
  t.shot = (name) => page.screenshot({ path: join(out, `editor-${name}.png`) });
  /** Pesannya ada di atas halaman. */
  t.shotTop = async (name) => { await page.evaluate(() => window.scrollTo(0, 0)); await sleep(100); await t.shot(name); };
  t.open = async (at) => { await page.goto(`${base}${at}`); await page.locator('h1').first().waitFor(); };
  if (id !== null) await t.open(`/host?edit=${id}`);
  await sleep(250);
  return t;
}
const refuse = (status, error, more = {}) => ({ status, body: { error, ...more } });

async function run(name, work) {
  console.log(`-- ${name}`);
  try { await work(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log('FAIL', name, e.message.split('\n').slice(0, 6).join('\n')); }
}

await run('Buat kuis lalu tulis soal', async () => {
  const t = await screen(null);
  await t.open('/host');
  await t.click('Buat kuis');
  await t.page.getByLabel('Judul kuis').fill(`Kuis Graf ${stamp}`);
  await t.shot('buat-kuis');
  await t.page.keyboard.press('Enter');
  await t.see('Kuis ini belum punya soal.');
  const id = Number(new URL(t.page.url()).searchParams.get('edit'));
  made.push(id);
  is('creating opens the editor', id > 0);
  await t.shot('kosong');
  await t.click('Tulis soal pertama');
  is('the first question has the focus', await soon(t.focus, 'q-text'), 'q-text');
  is('a new question is not blamed', await t.has('belum ditulis'), false);
  await sleep(2500);
  is('an untouched question is not sent', t.puts.length, 0);
  await t.page.keyboard.type('Apa itu graf?');
  await t.saved();
  is('saved as a draft', await stored(id), [q('Apa itu graf?', ['', '', '', ''], 0)]);
  // Mengetik dengan IME: teks sementara tidak merusak hasilnya.
  await t.page.locator('#q-option-1').click();
  const ime = await t.page.context().newCDPSession(t.page);
  for (const text of ['k', 'かn', 'かんじ']) { await ime.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }); await sleep(900); }
  await ime.send('Input.insertText', { text: '漢字' });
  is('text from an input method arrives whole', await t.value('q-option-1'), '漢字');
  await sleep(2500);
  await t.saved();
  is('and is saved whole', (await stored(id))[0].options[0], '漢字');
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  is('nothing to warn about', t.dialogs, []);
  await t.page.goBack(); // halaman bisa kembali persis seperti saat ditinggalkan
  await t.see('Soal 1 dari 1');
  await t.page.locator('#q-explanation').fill('Kembali lagi');
  await t.saved();
  await sleep(300);
  is('after the back button the editor keeps working', [await t.has('Soal 1 dari 1'), (await stored(id))[0].explanation], [true, 'Kembali lagi']);
  await t.page.close();
});

await run('Pilihan, urutan, dan urungkan', async () => {
  const id = await newQuiz('Laptop', complete), t = await screen(id);
  is('no projector size', await t.page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
  is('the status is there', await t.status(), 'Tersimpan');
  await t.shot('laptop');
  await t.click('Hapus pilihan A');
  is('another option goes: the same one is correct', await t.checked(), 'O(n log n)');
  is('focus on undo', await soon(t.focus, 'undo'), 'undo');
  await t.click('Hapus pilihan A');
  is('the correct one goes: none is marked', await t.checked(), null);
  is('asks for a new one', await t.has('Jawaban yang tadi benar sudah dihapus.'));
  await t.shot('jawaban-dihapus');
  await sleep(300);
  await t.saved();
  const after = await stored(id);
  is('saved with correct 0', [after[0].correct, after[0].options], [0, ['O(log n)', 'O(n)']]);
  is('settings that are not shown are kept', [after[1].settings, after[3].settings], [{ time_limit: 20 }, { 'points.multiplier': 2 }]);
  await t.click('Kembalikan');
  is('undo after saving brings the mark back', await t.checked(), 'O(n log n)');
  await t.click('Kembalikan');
  is('second undo', await t.page.locator('textarea[id^=q-option-]').evaluateAll((all) => all.map((e) => e.value)), complete[0].options);
  await soon(t.focus, 'q-options'); // "Kembalikan" memindahkan fokus sedikit kemudian; di komputer yang sibuk itu bisa sesudah baris berikut
  await t.page.locator('#q-title').focus();
  for (const key of ['Tab', 'Tab', 'Enter', 'Enter']) await t.page.keyboard.press(key);
  is('keyboard: two down', (await t.rows())[2], complete[0].text);
  is('the focus stays on the button', await soon(t.focus, 'Turun, geser soal ini ke bawah'), 'Turun, geser soal ini ke bawah');
  const grip = async (i) => { const g = t.page.locator('ol > li > span[aria-hidden]').nth(i); await g.scrollIntoViewIfNeeded(); const b = await g.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const a = await grip(3), b = await grip(1);
  await t.page.mouse.move(a.x, a.y); await t.page.mouse.down(); await t.page.mouse.move(a.x, b.y - 15, { steps: 6 }); await t.shot('seret'); await t.page.mouse.up();
  is('mouse drag 4 to 2', (await t.rows())[1], complete[3].text);
  await t.click('Hapus soal ini');
  is('question gone, focus on undo', [(await t.rows()).length, await soon(t.focus, 'undo')], [4, 'undo']);
  await sleep(300);
  await t.saved();
  is('and gone from the server', (await stored(id)).length, 4);
  await t.page.keyboard.press('Enter');
  is('undo by keyboard after saving', [(await t.rows())[3], await soon(t.focus, 'q-title')], [complete[0].text, 'q-title']);
  await t.page.getByText('Benar atau salah', { exact: true }).click();
  is('other type', [await t.checked(), await t.value('q-option-1')], [null, 'Benar']);
  await t.page.getByText('Pilihan ganda', { exact: true }).click();
  is('and back, nothing lost', await t.checked(), 'O(n log n)');
  await sleep(300);
  await t.saved();
  is('the server has the new order, whole', (await stored(id)).map((x) => x.text), [1, 3, 2, 0, 4].map((i) => complete[i].text));
  await t.page.close();
});

await run('Jeda simpan otomatis', async () => {
  const id = await newQuiz('Jeda', complete), t = await screen(id);
  await t.page.locator('#q-text').focus();
  await t.page.keyboard.press(lineEnd);
  await t.page.keyboard.type('xxxxxxxxxx', { delay: 250 });
  is('nothing is sent while typing', t.puts.length, 0);
  t.answer = { wait: 1500 };
  await sleep(2300);
  is('one save after the pause', t.puts.length, 1);
  await t.page.keyboard.type('y');
  is('typing during a save is not called saved', await t.status(), 'Menyimpan…');
  await sleep(1500);
  is('also not when that save is done', await t.status(), 'Menyimpan…');
  t.answer = null;
  await t.saved();
  is('the newest text goes next, 5 seconds apart', [t.puts.length, t.puts[1]?.at - t.puts[0].at > 4900, (await stored(id))[0].text.endsWith('xy')], [2, true, true]);
  t.answer = 'putus';
  await t.page.keyboard.type('z');
  await t.page.evaluate((to) => { location.href = to; }, `${base}/host`);
  await sleep(700);
  is('closing with unsaved changes warns', t.dialogs, ['beforeunload']);
  await t.page.close();
});

await run('Pindah aplikasi di HP langsung menyimpan', async () => {
  const id = await newQuiz('Sembunyi', complete), t = await screen(id);
  await t.page.locator('#q-explanation').fill('Sebelum pindah');
  await t.page.evaluate(() => { Object.defineProperty(document, 'hidden', { get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(400);
  is('saved at once', (await stored(id))[0].explanation, 'Sebelum pindah');
  await t.page.close();
});

await run('Pindah aplikasi saat masih menyimpan', async () => {
  const id = await newQuiz('Sembunyi lagi', complete), t = await screen(id);
  const hidden = (value) => t.page.evaluate((v) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, value);
  t.answer = { wait: 1500 };
  await t.page.locator('#q-explanation').fill('Satu');
  while (!t.puts.length) await sleep(50);
  await t.page.locator('#q-explanation').fill('Satu dua');
  await hidden(true);
  t.answer = null;
  await sleep(2100);
  is('the newer text follows at once', [t.puts.length, (await stored(id))[0].explanation], [2, 'Satu dua']);
  await hidden(false);
  await t.page.locator('#q-explanation').fill('Satu dua tiga');
  await sleep(700);
  is('in view again, saving waits for a pause as usual', t.puts.length, 2);
  await t.saved();
  await t.page.close();
});

await run('Dua jari di pegangan geser', async () => {
  const id = await newQuiz('Dua jari', complete), t = await screen(id);
  /** Sentuhan tiruan: [jenis, pointerId, baris]. */
  const touch = (...steps) => t.page.evaluate(async (all) => {
    for (const [type, pointerId, row] of all) {
      const grip = document.querySelectorAll('ol > li > span[aria-hidden]')[row], r = grip.getBoundingClientRect();
      const up = type === 'pointerup' || type === 'pointercancel';
      (type === 'pointerdown' ? grip : window).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, buttons: up ? 0 : 1, clientX: r.x + 5, clientY: r.y + r.height - 3 }));
      await new Promise((go) => setTimeout(go, 50));
    }
  }, steps);
  const order = async () => (await t.rows()).map((text) => complete.findIndex((x) => x.text === text));
  await touch(['pointerdown', 11, 0], ['pointerdown', 12, 3], ['pointermove', 12, 4], ['pointerup', 12, 4]);
  is('the second finger moves nothing', await order(), [0, 1, 2, 3, 4]);
  await touch(['pointermove', 11, 1], ['pointerup', 11, 1]);
  is('the first one still does', await order(), [1, 0, 2, 3, 4]);
  await touch(['pointermove', 13, 4], ['pointerup', 13, 4]);
  is('nothing is left behind', await order(), [1, 0, 2, 3, 4]);
  await touch(['pointerdown', 14, 0], ['pointermove', 14, 2], ['pointercancel', 14, 2], ['pointermove', 14, 3], ['pointerup', 14, 3]);
  is('a cancelled touch moves nothing', await order(), [1, 0, 2, 3, 4]);
  await t.page.close();
});

await run('Tinggi kolom tanpa field-sizing', async () => {
  const long = 'Kata yang cukup panjang untuk beberapa baris. '.repeat(8).trim();
  const id = await newQuiz('Tinggi', [q(long, [long.slice(0, 290), 'b'], 1, { explanation: long })]), t = await screen(null);
  await t.page.addInitScript(() => {
    const real = CSS.supports.bind(CSS);
    CSS.supports = (...all) => all[0] !== 'field-sizing' && real(...all);
    document.addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>textarea{field-sizing:fixed!important}</style>'));
  });
  await t.open(`/host?edit=${id}`);
  await t.see('Soal 1 dari 1');
  const heights = () => t.page.locator('textarea').evaluateAll((all) => all.map((e) => [e.clientHeight, e.scrollHeight]));
  const whole = async () => (await heights()).filter(([shown, needed]) => needed > shown + 1);
  await sleep(300);
  const wide = (await heights())[0][0];
  is('all text is visible', [await whole(), wide > 100], [[], true]);
  await t.page.setViewportSize({ width: 780, height: 860 });
  await sleep(300);
  is('also after the page becomes narrower', [await whole(), (await heights())[0][0] > wide], [[], true]);
  await t.page.locator('#q-text').fill('Pendek');
  is('and it shrinks again', (await heights())[0][0] < 60);
  await t.saved();
  await t.page.close();
});

await run('Jalan keluar yang tidak dijawab server', async () => {
  const id = await newQuiz('Diam', complete), t = await screen(null);
  // Batas 30 detik dipercepat menjadi 1 detik.
  await t.page.addInitScript(() => { const real = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = (ms) => real(ms / 30); });
  await t.open(`/host?edit=${id}`);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: complete.slice(1) });
  t.expected = true;
  await t.page.locator('#q-explanation').fill('Tulisanku');
  await t.see('Kuis ini sudah diubah di jendela lain.', 9000);
  let silent = true;
  await t.page.route('**/api/quizzes{,/*/questions}', (route) => (silent ? undefined : route.fallback()));
  await t.click('Simpan sebagai kuis baru');
  await t.page.getByText(/Server Khuizzz tidak menjawab/).waitFor({ timeout: 4000 });
  is('saving as a new quiz gives up after a while', await t.button('Simpan sebagai kuis baru').isVisible());
  await t.click('Buka versi terbaru');
  await t.click('Buang perubahanku');
  await t.see('Membuka…');
  await t.page.getByText(/Server Khuizzz tidak menjawab/).waitFor({ timeout: 4000 });
  is('opening the newest version too, and nothing typed is lost', [await t.button('Buka versi terbaru').isVisible(), await t.value('q-explanation')], [true, 'Tulisanku']);
  silent = false;
  await t.click('Buka versi terbaru');
  await t.click('Buang perubahanku');
  await t.see('Ini versi terbaru dari jendela lain.');
  await t.page.close();
});

await run('Pemberitahuan Kembalikan tidak menutupi apa pun', async () => {
  const text = 'Apa penyebab utama terjadinya siang dan malam di Bumi?';
  const many = (n) => Array.from({ length: n }, (_, i) => q(`${text} (${i + 1})`, ['Revolusi Bumi', 'Rotasi Bumi', 'Gerak Bulan', 'Kemiringan sumbu'], 2, { explanation: 'Bumi berputar pada porosnya.' }));
  /** Yang bisa ditekan atau ditulisi di balik pemberitahuan. */
  const covered = (page, where) => page.evaluate((within) => {
    const u = document.querySelector('[data-undo]').getBoundingClientRect();
    return [...document.querySelectorAll(within)].flatMap((e) => [...e.querySelectorAll('button, a, textarea, label, span[title]')]).filter((e) => e.checkVisibility() && !e.closest('[data-undo]')).filter((e) => {
      const r = e.getBoundingClientRect();
      return Math.min(r.right, u.right) - Math.max(r.left, u.left) > 1 && Math.min(r.bottom, u.bottom) - Math.max(r.top, u.top) > 1;
    }).map((e) => e.getAttribute('aria-label') ?? (e.textContent || e.id));
  }, where);
  const scroll = async (page, to) => { await page.evaluate((y) => window.scrollTo(0, y), to); await sleep(80); };
  for (const [width, height] of [[1024, 768], [820, 1180], [768, 1024], [1280, 860], [390, 844]]) for (const n of [2, 6, 12]) {
    const t = await screen(null), phone = width < 768, found = {};
    await t.page.setViewportSize({ width, height });
    await t.open(`/host?edit=${await newQuiz(`${n} soal`, many(n))}`);
    await t.page.locator('ol button').nth(1).click();
    await t.click('Hapus soal ini');
    await soon(t.focus, 'undo'); // gulir dari aplikasi sudah lewat sebelum skrip menggulir
    await sleep(80);
    if (n === 6) await t.shot(`kembalikan-${width}`);
    if (!phone) for (const to of [0, 200, 1e6]) { await scroll(t.page, to); found[`list ${to}`] = await covered(t.page, 'nav'); }
    await scroll(t.page, 1e6);
    found.question = await covered(t.page, 'main');
    const text = await t.page.locator('[data-undo] p').evaluate((e) => e.getBoundingClientRect().height);
    if (phone) {
      await t.click('Semua soal');
      await soon(() => t.page.evaluate(() => document.activeElement.id.startsWith('row-')), true);
      await scroll(t.page, 1e6);
      found.list = await covered(t.page, 'main');
    }
    is(`${width}x${height}, ${n} questions: nothing stays covered`, Object.entries(found).filter(([, all]) => all.length), []);
    is('and its text takes two lines at most', text <= 49);
    await t.page.close();
  }
  // Pesan terpanjang, di kolom tersempit.
  for (const width of [768, 390]) {
    const t = await screen(null), full = await newQuiz('Penuh', [q(text, Array.from({ length: 6 }, (_, i) => `Pilihan jawaban yang panjangnya lebih dari empat puluh ${i}`), 1)]);
    await t.page.setViewportSize({ width, height: 844 });
    await t.open(`/host?edit=${full}`);
    if (width === 390) await t.page.locator('ol button').first().click();
    await t.click('Hapus pilihan A');
    await t.click('Tambah pilihan');
    await t.see('kurangi satu pilihan dulu');
    await soon(t.focus, 'q-option-6'); // pilihan baru mendapat fokus, dan halaman bisa bergulir karenanya
    await scroll(t.page, 1e6);
    is(`${width}: the longest notice covers nothing either`, await covered(t.page, 'main'), []);
    await t.saved();
    await t.page.close();
  }
  // Soal terakhir dihapus: tidak ada daftar lagi.
  const t = await screen(await newQuiz('Satu', many(1)));
  await t.click('Hapus soal ini');
  await t.see('Kuis ini belum punya soal.');
  is('without questions it is still there', [await soon(t.focus, 'undo'), await covered(t.page, 'main')], ['undo', []]);
  await t.click('Kembalikan');
  is('and works', (await t.rows()).length, 1);
  await t.saved();
  await t.page.close();
});

await run('Pratinjau HP', async () => {
  const word = 'Taumatawhakatangihangakoauauotamateaturipukakapikimaungahoronukupokaiwhenuakitanatahu';
  const id = await newQuiz('Pratinjau', [...complete, q('Soal panjang. '.repeat(100), [word, 'b'], 1)]);
  const see = (page) => page.locator('[data-preview]:visible').evaluate((e) => ({
    bar: [...e.querySelectorAll('header p, header strong, header [role=timer]')].map((x) => [...x.childNodes].map((n) => n.data ?? '').join('')).join(' '), text: e.querySelector('h1').textContent, options: [...e.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ')), inert: e.inert, width: e.offsetWidth,
  }));
  const bar = async (page) => (await see(page)).bar;
  const t = await screen(id);
  is('it shows the open question as a phone does', await see(t.page), { bar: 'Soal 1 dari 6 0:30', text: complete[0].text, options: ['A O(n²)', 'B O(n log n)', 'C O(log n)', 'D O(n)'], inert: true, width: 360 });
  is('no button where it stands beside the question', await t.button('Lihat di HP').isVisible(), false);
  const look = () => t.page.locator('[data-preview] ul').evaluate((e) => e.innerHTML), before = await look();
  await t.page.locator('#q-correct-3').click();
  is('another correct answer changes nothing in it', await look(), before);
  is('nor is the explanation in it', (await t.page.locator('[data-preview]').innerText()).includes('Sekitar log n'), false);
  await t.page.locator('#q-text').focus();
  await t.page.keyboard.press(lineEnd);
  const typed = [];
  for (const key of ' ya') { await t.page.keyboard.type(key); typed.push((await see(t.page)).text.length); }
  is('it follows every key, and the focus stays', [typed.at(-1) - typed[0], await t.focus()], [2, 'q-text']);
  await t.page.locator('#q-text').fill('');
  await t.page.locator('#q-option-1').fill(' ');
  is('what is empty has a placeholder', await see(t.page).then((x) => [x.text, x.options[0]]), ['Pertanyaan', 'A Pilihan A']);
  await sleep(1200);
  is('its clock stands still', await bar(t.page), 'Soal 1 dari 6 0:30');
  await t.page.locator('ol button').nth(1).click();
  is('true or false, with its own time limit', await see(t.page).then((x) => [x.bar, x.options]), ['Soal 2 dari 6 0:20', ['A Benar', 'B Salah']]);
  await t.page.locator('ol button').nth(3).click();
  is('its own multiplier', await bar(t.page), 'Soal 4 dari 6 Poin ×2 0:30');
  await t.shot('pratinjau');
  await t.page.locator('ol button').nth(5).click();
  await sleep(100);
  const scroller = t.page.locator('[aria-label="Tampilan di HP peserta"]:visible'), box = await scroller.boundingBox();
  is('it fits the window', box.y + box.height <= 860);
  await t.page.mouse.move(box.x + 50, box.y + 200); await t.page.mouse.wheel(0, 300);
  is('and scrolls inside', await soon(() => scroller.evaluate((e) => e.scrollTop > 0 && scrollY === 0), true));
  is('a very long word stays on the billboard', await t.page.evaluate(() => document.querySelector('#q-options li').getBoundingClientRect().right < document.querySelector('[aria-labelledby=q-title]').getBoundingClientRect().right));
  await t.saved();
  await t.page.close();

  for (const [kind, width] of [['laptop', 1024], ['laptop', 820], ['phone', 360]]) {
    const s = await screen(null, kind);
    if (kind === 'laptop') await s.page.setViewportSize({ width, height: 1100 });
    await s.open(`/host?edit=${id}`);
    await s.page.locator('ol button').nth(3).click();
    await sleep(100);
    is(`${width}: it is behind a button`, await s.page.locator('[data-preview]:visible').count(), 0);
    await s.click('Lihat di HP');
    const dialog = s.page.getByRole('dialog', { name: 'Tampilan di HP peserta' });
    is('which opens it', await see(s.page).then((x) => [x.bar, x.width, x.inert]), ['Soal 4 dari 6 Poin ×2 0:30', 360, true]);
    is('the focus is in the dialog, on closing', (await s.focus()).trim(), 'Tutup');
    if (kind === 'phone') is('on a phone it takes the whole screen', await dialog.evaluate((e) => [e.offsetWidth, e.offsetHeight]), [360, 780]);
    await s.shot(`pratinjau-${width}`);
    await s.click('Tutup');
    is('closed, the focus returns', [await soon(s.focus, 'q-preview'), await dialog.count()], ['q-preview', 0]);
    await s.page.keyboard.press('Enter');
    await dialog.waitFor();
    await s.page.keyboard.press('Escape');
    is('also with the keyboard', [await soon(s.focus, 'q-preview'), await dialog.count()], ['q-preview', 0]);
    if (kind === 'phone') {
      await s.click('Lihat di HP');
      await s.page.goBack();
      is('the back button closes it and returns to the list', [await soon(() => dialog.count(), 0), await soon(s.focus, 'row-4')], [0, 'row-4']);
    }
    await s.page.close();
  }

  // Aturan kuis ditirukan di jawaban server, hanya untuk kuis ini. Dengan pengaturan sungguhan: main-pengaturan.mjs.
  const r = await screen(null);
  let phone = { time_limit: 75, multiplier: 3, question_on_phone: false };
  await r.page.route(`**/api/quizzes/${id}/questions`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch(), { phone: _, ...rest } = await response.json();
    await route.fulfill({ response, json: { ...rest, ...(phone && { phone }) } });
  });
  await r.open(`/host?edit=${id}`);
  await r.see('Soal 1 dari 6');
  is('the rules of the quiz: only letters', await see(r.page).then((x) => [x.bar, x.text, x.options]), ['Soal 1 dari 6 Poin ×3 1:15', 'Pilih huruf sesuai layar kelas', ['A', 'B', 'C', 'D']]);
  is('and it says why', await r.has('teks soal hanya ada di layar kelas'));
  await r.shot('pratinjau-huruf');
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: unfinished });
  r.expected = true; // 409
  await r.page.locator('#q-explanation').fill('Untuk kuis baru');
  await r.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await r.click('Simpan sebagai kuis baru');
  await r.see('Tulisanmu sekarang ada di kuis baru');
  const copy = Number(new URL(r.page.url()).searchParams.get('edit')), own = { bar: 'Soal 1 dari 6 0:30', text: 'Pertanyaan' };
  made.push(copy);
  is('saved as a new quiz, it shows the rules of that one', await see(r.page).then(({ bar, text }) => ({ bar, text })), own);
  await r.page.reload();
  await r.see('Soal 1 dari 6');
  is('the same as after a reload', [copy !== id, await see(r.page).then(({ bar, text }) => ({ bar, text }))], [true, own]);
  await r.open(`/host?edit=${id}`);
  await r.see('Soal 1 dari 5');
  phone = { time_limit: null, multiplier: 1, question_on_phone: true };
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: complete });
  await r.page.locator('#q-explanation').fill('Tulisanku');
  await r.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await r.click('Buka versi terbaru');
  await r.click('Buang perubahanku');
  await r.see('Ini versi terbaru dari jendela lain.');
  is('the newest version brings its own rules', await see(r.page).then((x) => [x.bar, x.text]), ['Soal 1 dari 5', complete[0].text]);
  phone = null;
  await r.page.reload();
  await r.see('Soal 1 dari 5');
  await r.page.locator('ol button').nth(1).click();
  is('without rules from the server it still works', await see(r.page).then((x) => [x.bar, x.options.length]), ['Soal 2 dari 5 0:20', 2]);
  await r.page.close();
});

/** Data EXIF seperti dari HP: dipegang tegak (orientasi 6), merek kamera, dan lokasi GPS. */
function exif() {
  const text = 'KameraUji\0', b = Buffer.alloc(8 + 2 + 3 * 12 + 4 + 2 + 12 + 4 + text.length), gps = 50, at = gps + 18;
  b.write('MM\0*', 0, 'latin1'); b.writeUInt32BE(8, 4); b.writeUInt16BE(3, 8);
  const field = (o, tag, type, count) => { b.writeUInt16BE(tag, o); b.writeUInt16BE(type, o + 2); b.writeUInt32BE(count, o + 4); };
  field(10, 0x010f, 2, text.length); b.writeUInt32BE(at, 18);
  field(22, 0x0112, 3, 1); b.writeUInt16BE(6, 30);
  field(34, 0x8825, 4, 1); b.writeUInt32BE(gps, 42);
  b.writeUInt16BE(1, gps); field(gps + 2, 1, 2, 2); b.write('S\0', gps + 10, 'latin1');
  b.write(text, at, 'latin1');
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(b.length + 8, 2);
  return Buffer.concat([head, Buffer.from('Exif\0\0', 'latin1'), b]);
}

await run('Gambar soal', async () => {
  const id = await newQuiz('Gambar', complete), t = await screen(id);
  /** Digambar di browser: foto dengan warna di keempat sudutnya dan bintik supaya berkasnya besar, atau gambar garis yang tembus pandang. */
  const draw = async (kind, w, h) => Buffer.from(await t.page.evaluate(async ([kind, w, h]) => {
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), p = c.getContext('2d');
    if (kind === 'foto') {
      ['#c33', '#3c3', '#33c', '#cc3'].forEach((color, i) => { p.fillStyle = color; p.fillRect((i % 2) * w / 2, Math.floor(i / 2) * h / 2, w / 2, h / 2); });
      const d = p.getImageData(0, 0, w, h);
      for (let i = 0; i < d.data.length; i++) if (i % 4 < 3) d.data[i] += Math.random() * 90 - 45;
      p.putImageData(d, 0, 0);
    } else { p.lineWidth = w / 60; p.strokeStyle = '#123'; p.beginPath(); p.moveTo(w * 0.1, h * 0.9); p.lineTo(w * 0.5, h * 0.1); p.lineTo(w * 0.9, h * 0.9); p.closePath(); p.stroke(); }
    const blob = await new Promise((done) => c.toBlob(done, kind === 'foto' ? 'image/jpeg' : 'image/png', 0.95));
    let s = ''; for (const x of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(x);
    return btoa(s);
  }, [kind, w, h]), 'base64');
  const raw = await draw('foto', 4000, 3000), photo = Buffer.concat([raw.subarray(0, 2), exif(), raw.subarray(2)]);
  const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
  const foto = file('foto.jpg', 'image/jpeg', photo), garis = file('segitiga.png', 'image/png', await draw('garis', 800, 600));
  const input = t.page.locator('#q-image input'), keys = async () => (await stored(id)).map((x) => x.image ?? null);
  /** Berkas yang tersimpan di server, dan yang terlihat di keempat sudutnya. */
  const kept = async (key) => {
    const res = await api.get(`${base}/media/${key}`), body = await res.body();
    const seen = await t.page.evaluate(async (src) => {
      const i = new Image(); i.src = src; await i.decode();
      const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight }), p = c.getContext('2d');
      p.drawImage(i, 0, 0);
      const name = (x, y) => { const d = p.getImageData(x * c.width - 20, y * c.height - 20, 40, 40).data, m = [0, 1, 2].map((k) => { let n = 0; for (let j = k; j < d.length; j += 4) n += d[j]; return n / 1600 > 128 ? 1 : 0; }); return { '1,0,0': 'merah', '0,1,0': 'hijau', '0,0,1': 'biru', '1,1,0': 'kuning' }[m] ?? String(m); };
      return { size: [i.naturalWidth, i.naturalHeight], corners: [name(0.25, 0.25), name(0.75, 0.25), name(0.25, 0.75), name(0.75, 0.75)], clear: p.getImageData(2, 2, 1, 1).data[3] === 0 };
    }, `/media/${key}`);
    return { type: res.headers()['content-type'], body, ...seen };
  };
  is('the photo is what a phone makes', [photo.length > 2_000_000, photo.includes('KameraUji'), await t.page.evaluate(async (b) => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])); return [i.width, i.height]; }, photo.toString('base64'))], [true, true, [3000, 4000]]);
  await t.shot('gambar-kosong');
  const [chooser] = await Promise.all([t.page.waitForEvent('filechooser'), t.click('Tambah gambar')]);
  await chooser.setFiles(foto);
  await t.button('Ganti gambar soal ini').waitFor();
  await t.saved();
  let [first] = await keys(), one = await kept(first);
  is('a large photo becomes small, upright, and tells nothing else', [one.type, one.size, one.corners, one.body.length <= 500_000, ['Exif', 'KameraUji', 'GPS'].some((x) => one.body.includes(x))], ['image/jpeg', [1200, 1600], ['biru', 'merah', 'kuning', 'hijau'], true, false]);
  console.log(`     ${photo.length} -> ${one.body.length} byte`);
  const boxes = () => t.page.locator('#q-image img, [data-preview]:visible img').evaluateAll((all) => all.map((e) => [e.getAttribute('src').split('/').at(-1), e.alt, e.naturalWidth > 0, e.offsetHeight <= 208]));
  is('it shows in the field and in the preview', await soon(boxes, [[first, 'Gambar soal', true, true], [first, 'Gambar soal', true, true]]), [[first, 'Gambar soal', true, true], [first, 'Gambar soal', true, true]]);
  await sleep(100);
  await t.shot('gambar-laptop');
  await input.setInputFiles(garis);
  await t.see('Gambar soal 1 diganti.');
  await t.saved();
  const [second] = await keys();
  one = await kept(second);
  is('replaced by a drawing, which stays transparent', [second !== first, one.type, one.size, one.clear], [true, 'image/png', [800, 600], true]);
  await t.click('Kembalikan');
  await sleep(200);
  await t.saved();
  is('undo brings the old one back', await keys(), [first, null, null, null, null]);
  await t.click('Hapus gambar soal ini');
  is('removed, focus on undo', [await soon(t.focus, 'undo'), await t.button('Tambah gambar').isVisible()], ['undo', true]);
  await sleep(200);
  await t.saved();
  is('and gone from the server', [await keys(), 'image' in (await stored(id))[0]], [[null, null, null, null, null], false]);
  await t.click('Kembalikan');
  await sleep(200);
  await t.saved();
  await t.page.reload();
  await t.button('Ganti gambar soal ini').waitFor();
  is('after a reload it is there', await soon(boxes, [[first, 'Gambar soal', true, true], [first, 'Gambar soal', true, true]]), [[first, 'Gambar soal', true, true], [first, 'Gambar soal', true, true]]);

  // Berkas yang tidak bisa dibaca, dan jawaban server yang lain.
  await t.page.locator('ol button').nth(1).click();
  await input.setInputFiles(file('foto.heic', 'image/heic', Buffer.from('....ftypheic tidak bisa dibaca')));
  await t.see('Browser ini tidak bisa membaca berkas itu.');
  is('trying the same file again is not offered', [await t.button('Coba lagi').count(), await t.button('Pilih gambar lain').isVisible()], [0, true]);
  await t.shot('gambar-galat');
  const big = Buffer.from(garis.buffer);
  big.writeUInt32BE(30_000, 16); big.writeUInt32BE(30_000, 20);
  await input.setInputFiles(file('raksasa.png', 'image/png', big));
  await t.see('Gambar ini terlalu besar untuk diolah browser.');
  let reply = null, sent = 0;
  await t.page.route('**/api/images?*', async (route) => {
    sent++;
    if (!reply) return route.fallback();
    if (reply.wait) { const { wait } = reply; await wait; return route.fallback(); }
    t.expected = true;
    return reply === 'putus' ? route.abort('internetdisconnected') : route.fulfill({ status: reply.status, json: reply.body });
  });
  for (const [status, code, says] of [[415, 'image_type', 'Server hanya menerima'], [413, 'image_too_large', 'masih terlalu besar'], [422, 'image_dimensions', 'terlalu lebar'], [409, 'image_limit', 'sudah mencapai batas'],
    [409, 'image_storage_full', 'sudah penuh'], [501, 'images_off', 'dimatikan di server'], [503, 'failed', 'server sedang sibuk'], [401, 'login_required', 'sesi masukmu sudah berakhir'], [403, 'not_host', 'belum bisa menambah gambar'], [403, 'other_account', 'Akun lain sedang masuk']]) {
    reply = refuse(status, code);
    await input.setInputFiles(garis);
    await t.see(says);
  }
  reply = 'putus';
  await input.setInputFiles(garis);
  await t.see('Gambar belum terunggah karena server Khuizzz tidak menjawab.');
  await t.page.locator('ol button').nth(3).click();
  is('from another question the failure is still in view', [await t.page.locator('ol li').nth(1).getByText('Gambar gagal').isVisible(), await t.page.locator('header').getByRole('button', { name: 'Gambar gagal' }).isVisible()], [true, true]);
  await t.page.locator('header').getByRole('button', { name: 'Gambar gagal' }).click();
  is('and one click away', [await soon(t.focus, 'q-image'), await t.has('Soal 2 dari 5')], ['q-image', true]);
  reply = null;
  await t.click('Coba lagi');
  await t.button('Ganti gambar soal ini').waitFor();
  await t.saved();
  is('trying again works', (await keys()).map(Boolean), [true, true, false, false, false]);

  // Unggahan yang lambat, sementara soalnya dipindah, soal lain dibuka, dan yang satu dihapus.
  const slow = () => { let go; reply = { wait: new Promise((done) => (go = done)) }; return go; };
  const go = slow(), before = sent;
  await t.page.locator('ol button').nth(2).click();
  await input.setInputFiles(garis);
  is('the status does not say that all is saved', await soon(t.status, 'Mengunggah…'), 'Mengunggah…');
  await t.shot('gambar-mengunggah');
  await t.click('Turun, geser soal ini ke bawah');
  await t.page.locator('ol button').nth(4).click();
  await input.setInputFiles(garis);
  await t.click('Hapus soal ini');
  while (sent < before + 2) await sleep(50);
  await t.page.locator('ol button').nth(0).click();
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.see('Masih ada gambar yang belum terunggah');
  await t.shot('gambar-keluar');
  await t.click('Tetap di sini');
  await t.page.evaluate((to) => { location.href = to; }, `${base}/host`);
  await sleep(500);
  is('closing the page warns too', t.dialogs, ['beforeunload']);
  await t.page.goto(`${base}/host?edit=${id}`);
  await t.see('Soal 1 dari 4');
  go();
  t.dialogs.length = 0;
  const go2 = slow(), was = sent;
  await t.page.locator('ol button').nth(2).click();
  await input.setInputFiles(garis);
  await t.click('Naik, geser soal ini ke atas');
  await t.page.locator('ol button').nth(3).click();
  const gone = await t.value('q-text');
  await input.setInputFiles(garis);
  while (sent < was + 2) await sleep(50);
  await t.click('Hapus soal ini');
  await t.page.locator('ol button').nth(0).click();
  const texts = await t.rows();
  go2();
  await t.saved();
  const mine = async () => (await stored(id)).map((x) => [x.text, Boolean(x.image)]);
  is('a slow image lands on its own question', await mine(), texts.map((text, i) => [text, i < 2 || text === complete[1].text]));
  await t.click('Kembalikan');
  await sleep(300);
  await t.saved();
  is('and a question that was deleted meanwhile has it when it comes back', (await mine()).at(-1), [gone, true]);
  reply = null;

  // Batal, tempel, dan seret.
  const go3 = slow();
  await t.page.locator('ol button').nth(2).click();
  const had = await t.page.locator('#q-image img').count(), images = await keys();
  await input.setInputFiles(garis);
  await t.click('Batal');
  go3();
  await sleep(600);
  is('a cancelled image never lands', [await t.page.locator('#q-image img').count(), await keys()], [had, images]);
  reply = null;
  const give = (type, text) => t.page.evaluate(([type, b, text]) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'gambar.png', { type: 'image/png' }));
    if (text) data.setData('text/plain', text);
    return document.querySelector('#q-text').dispatchEvent(type === 'paste' ? new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }) : new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }));
  }, [type, garis.buffer.toString('base64'), text]);
  is('text with a picture of itself is pasted as text', [await give('paste', 'sel'), await t.page.locator('#status', { hasText: 'Mengunggah' }).count()], [true, 0]);
  await input.setInputFiles(garis);
  is('an image that was chosen in its field keeps the focus there', await soon(t.focus, 'q-image'), 'q-image');
  await t.see('Gambar soal 3 diganti.');
  for (const [way, text] of [['paste', ''], ['paste', 'gambar.png'], ['drop', '']]) { // Finder di Mac memberi nama berkasnya sebagai teks
    await t.page.locator('#q-text').click();
    await t.page.keyboard.press(lineEnd);
    const last = await t.page.locator('#q-image img').getAttribute('src').catch(() => null);
    is(`${way}: the browser does nothing else with it`, await give(way, text), false);
    is(`${way}: it becomes the image`, await soon(async () => { const now = await t.page.locator('#q-image img').getAttribute('src'); return now !== last; }, true), true);
    await sleep(100);
    await t.page.keyboard.type(` ${way}`);
    is(`${way}: the next keys still go into the text`, [await t.focus(), (await t.value('q-text')).endsWith(` ${way}`)], ['q-text', true]);
  }
  await t.saved();

  // Keluar sementara gambarnya masih diunggah, lalu server menolaknya untuk seterusnya: halamannya tetap terbuka dan alasannya terlihat.
  {
    let answerNow;
    const until = new Promise((done) => (answerNow = done)), asked = sent;
    const refuseLate = async (route) => { sent++; await until; t.expected = true; await route.fulfill({ status: 409, json: refuse(409, 'image_limit').body }); };
    await t.page.route('**/api/images?*', refuseLate);
    await input.setInputFiles(garis);
    while (sent === asked) await sleep(50);
    await t.page.getByRole('link', { name: 'Kuis saya' }).click();
    await t.see('Masih ada gambar yang belum terunggah');
    answerNow();
    await t.see('sudah mencapai batas');
    await sleep(500);
    is('an image that is refused while leaving keeps the page open', [new URL(t.page.url()).search, await t.page.getByText('Masih ada gambar yang belum terunggah').count()], [`?edit=${id}`, 0]);
    await t.shot('gambar-ditolak-saat-keluar');
    await t.page.getByRole('link', { name: 'Kuis saya' }).click();
    await t.page.waitForURL((url) => !url.search.includes('edit'), { timeout: 5000 });
    is('the teacher who has seen it can leave', new URL(t.page.url()).search, '?daftar');
    await t.page.unroute('**/api/images?*', refuseLate);
    await t.open(`/host?edit=${id}`);
    await t.button('Ganti gambar soal ini').waitFor();
  }

  // Keluar sementara gambarnya masih diunggah: gambar yang lalu masuk disimpan dulu, juga bila penyimpanannya lambat atau baru berhasil sesudah diulang.
  for (const [how, answer] of [['a slow save', { wait: 1000 }], ['a lost connection', 'putus']]) {
    await t.page.locator('ol button').nth(0).click();
    await sleep(5000); // penyimpanan berikutnya tidak perlu menunggu
    const arrive = slow(), asked = sent, puts = t.puts.length, [last] = await keys();
    t.dialogs.length = 0;
    await input.setInputFiles(garis);
    while (sent === asked) await sleep(50);
    await t.page.getByRole('link', { name: 'Kuis saya' }).click();
    await t.see('Masih ada gambar yang belum terunggah');
    t.answer = answer;
    arrive();
    if (answer === 'putus') {
      await t.see('Kalau keluar sekarang, perubahan itu hilang.');
      is(`${how}: the page stays`, [new URL(t.page.url()).search, (await keys())[0] === last], [`?edit=${id}`, true]);
      t.answer = null;
    }
    await t.page.waitForURL((url) => !url.search.includes('edit'), { timeout: 15_000 });
    const [now] = await keys();
    is(`${how}: the image that lands while leaving is stored first`, [t.puts.length > puts, Boolean(now) && now !== last, t.dialogs], [true, true, []]);
    t.answer = reply = null;
    await t.open(`/host?edit=${id}`);
    await t.button('Ganti gambar soal ini').waitFor();
  }

  // Salinan, dan gambar yang tidak dikenal server.
  const all = await keys(), copied = await send('POST', '/api/quizzes', { title: `Salinan gambar ${stamp}`, from: id });
  made.push(copied.id);
  is('a duplicate keeps the images', (await stored(copied.id)).map((x) => x.image ?? null), all);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: complete });
  t.expected = true;
  await t.page.locator('#q-explanation').fill('Punyaku');
  await t.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await t.click('Simpan sebagai kuis baru');
  await t.see('Tulisanmu sekarang ada di kuis baru');
  const copy = Number(new URL(t.page.url()).searchParams.get('edit'));
  made.push(copy);
  is('so does "Simpan sebagai kuis baru"', (await stored(copy)).map((x) => x.image ?? null), all);
  await t.page.close();

  const u = await screen(null);
  let off = false;
  await u.page.route(`**/api/quizzes/${copy}/questions`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch(), { images, ...body } = await res.json();
    if (!off) body.questions[0].image = 'tidakada.png';
    return route.fulfill({ response: res, json: off ? body : { ...body, images } });
  });
  u.expected = true; // 404 dan 422
  await u.open(`/host?edit=${copy}`);
  await u.page.locator('ol button').nth(1).click();
  await u.page.locator('#q-explanation').fill('Lain');
  await u.see('Perlu diperbaiki: gambar', 9000);
  await u.click('Perbaiki soal 1');
  is('an image that the server does not know can be removed', [await soon(u.focus, 'q-image'), await u.has('Server tidak mengenali gambar ini.')], ['q-image', true]);
  await u.shot('gambar-tidak-dikenal');
  await u.click('Hapus gambar soal ini');
  await u.saved();
  is('then everything is saved', [(await stored(copy))[0].image, (await stored(copy))[1].explanation], [undefined, 'Lain']);
  off = true;
  await u.page.reload();
  await u.page.locator('ol button').nth(1).click();
  is('without images there is no field, only a note', [await u.page.locator('#q-image').count(), await u.has('Soal ini punya gambar.')], [0, true]);
  const there = (await stored(copy))[1].image;
  await u.page.locator('#q-explanation').fill('Tetap');
  await u.saved();
  is('and a save keeps the image', [(await stored(copy))[1].image, (await stored(copy))[1].explanation], [there, 'Tetap']);
  await u.page.close();

  // Halaman dari server lama belum tahu akunnya. Yang sudah diketahui tidak pernah diganti: halaman ini milik akun itu.
  const w = await screen(null), hosts = [];
  let says = {};
  await w.page.route(`**/api/quizzes/${copy}/questions`, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch(), { images, host, ...body } = await res.json();
    return route.fulfill({ response: res, json: { ...body, ...(says && { images, host, ...says }) } });
  });
  await w.page.route('**/api/images?*', (route) => { hosts.push(new URL(route.request().url()).searchParams.get('host')); return route.fallback(); });
  says = null;
  await w.open(`/host?edit=${copy}`);
  is('a page from before images has no field', await w.page.locator('#q-image').count(), 0);
  for (says of [{}, { host: 5 }]) {
    const read = w.page.waitForResponse((r) => r.request().method() === 'GET' && r.url().endsWith('/questions'));
    await w.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await read;
    await w.page.locator('#q-image').waitFor();
    await sleep(100);
    await w.page.locator('#q-image input').setInputFiles(garis);
    await w.button('Ganti gambar soal ini').waitFor();
    await w.saved();
  }
  is('it learns whose quiz it is, and keeps that', hosts, ['0', '0']);
  await w.page.close();

  const p = await screen(copy, 'phone');
  await p.page.locator('ol button').nth(1).click();
  await p.button('Ganti gambar soal ini').waitFor();
  await soon(() => p.page.locator('#q-image img').evaluate((e) => e.naturalWidth > 0), true);
  await p.page.locator('#q-image').scrollIntoViewIfNeeded();
  await sleep(200);
  await p.shot('hp-gambar');
  is('phone: targets of 44 px, no sideways scroll', await p.page.evaluate(() => [[...document.querySelectorAll('#q-image button')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).length, document.documentElement.scrollWidth]), [0, 360]);
  await p.click('Lihat di HP');
  await sleep(300);
  is('phone: the preview has it too', await p.page.locator('[data-preview]:visible img').evaluate((e) => [e.naturalWidth > 0, e.offsetHeight <= 208]), [true, true]);
  await p.shot('hp-gambar-pratinjau');
  await p.page.close();
});

await run('Kuis yang sedang berjalan tidak diambil alih', async () => {
  const id = await newQuiz('Berjalan', complete), game = await screen(null, 'phone');
  await game.open(`/host?kuis=${id}`);
  const size = () => game.page.evaluate(() => getComputedStyle(document.documentElement).fontSize);
  is('on a phone, the start page has buttons for fingers', await size(), '16px');
  await game.click('Buka ruang tunggu');
  const running = game.button('Tutup ruang');
  await running.waitFor();
  is('and a running game keeps its own size', await size(), '14px');
  await game.shot('hp-ruang');

  const t = await screen(id, 'phone'), link = t.page.getByRole('link', { name: 'Lanjutkan kuis yang berjalan' });
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await link.waitFor();
  await sleep(500);
  is('the list opens beside it', [await t.page.getByRole('heading', { name: 'Kuis saya' }).isVisible(), await running.isVisible()], [true, true]);
  await t.shot('kuis-saya-berjalan');
  await t.open('/masuk'); // seperti sesudah masuk dengan Google
  await link.waitFor();
  await sleep(500);
  is('also after logging in', [new URL(t.page.url()).search, await running.isVisible()], ['?daftar', true]);
  await game.page.reload();
  await running.waitFor();
  is('a reload goes on with the game', await size(), '14px');
  await link.click();
  await t.button('Tutup ruang').waitFor();
  is('the link goes on with it here', await game.has('dibuka di'), true);
  await t.click('Tutup ruang');
  await t.page.getByRole('dialog').or(t.page.getByRole('alertdialog')).getByRole('button', { name: 'Tutup ruang' }).click();
  await t.page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  await t.open('/host?daftar');
  await t.page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  is('no link without a game', await link.count(), 0);
  await t.page.close();
  await game.page.close();
});

await run('Tombol kembali: halaman tersembunyi sampai akunnya pasti', async () => {
  const A = { email: 'a@example.com', name: 'A', role: 'host' }, B = { email: 'b@example.com', name: 'B', role: 'host' };
  /** me: akun yang masuk, null bila sudah keluar, atau "putus", 500, "diam". */
  const editor = async (name) => {
    const quiz = await newQuiz(name, complete), t = await screen(null);
    Object.assign(t, { quiz, me: A, checks: 0 });
    await t.page.route('**/api/me', async (route) => {
      t.checks++;
      if (typeof t.me === 'string' || t.me === 500) t.expected = true;
      if (t.me === 'diam') return;
      if (t.me === 'putus') return route.abort('internetdisconnected');
      if (t.me === 500) return route.fulfill({ status: 500, json: { error: 'failed' } });
      const user = t.me;
      await sleep(300);
      return route.fulfill({ json: user ? { login: true, user, may_host: true } : { login: true } });
    });
    await t.open(`/host?edit=${quiz}`);
    await t.see('Soal 1 dari 5');
    // Halaman yang disimpan utuh oleh browser: peristiwanya ditirukan, karena Playwright mematikan penyimpanan itu.
    t.event = (e) => t.page.evaluate((n) => void window.dispatchEvent(new PageTransitionEvent(n, { persisted: true })), e);
    t.back = async () => { await t.event('pagehide'); await t.event('pageshow'); };
    t.seen = () => t.page.locator('#q-text').isVisible();
    /** Tidak terlihat, tidak ada untuk pembaca layar, dan tidak tercapai dengan Tab; tetapi masih terpasang. */
    t.shut = async () => {
      const reached = [];
      for (let i = 0; i < 6; i++) { await t.page.keyboard.press('Tab'); reached.push(await t.page.evaluate(() => !!document.activeElement.closest('[inert]'))); }
      return [await t.seen(), await t.page.getByRole('textbox').count(), await t.page.getByRole('radio').count(), reached.includes(true), await t.page.locator('#q-text').count()];
    };
    return t;
  };
  const shut = [false, 0, 0, false, 1];

  const t = await editor('Kembali');
  await t.page.locator('#q-text').focus();
  await t.event('pagehide');
  is('left hidden', await t.seen(), false);
  await t.event('pageshow');
  is('and hidden until the server has answered, with a text', [await t.seen(), await t.has('Memuat…')], [false, true]);
  await sleep(600);
  const at = await soon(t.focus, 'q-text');
  is('still logged in: as it was left', [await t.seen(), await t.value('q-text'), at], [true, complete[0].text, 'q-text']);
  t.me = null;
  await t.back();
  await t.see('Masuk lagi untuk membuka halaman ini');
  is('logged out: nothing to see or reach', await t.shut(), shut);
  const reads = () => t.asked.filter((x) => x === `GET /api/quizzes/${t.quiz}/questions`).length, before = reads();
  t.me = B;
  await t.click('Sudah masuk, lanjutkan');
  await sleep(600);
  is('another account starts with a fresh page', [reads() > before, await t.seen()], [true, true]);
  await t.page.close();

  for (const [me, answer, says] of [
    ['putus', 'putus', /Server Khuizzz tidak menjawab/],
    [500, refuse(503, 'failed'), 'Server belum bisa memeriksa akunmu.'],
    ['diam', 'putus', /Server Khuizzz tidak menjawab/],
    [null, refuse(401, 'login_required'), 'Masuk lagi untuk membuka halaman ini'],
  ]) {
    const u = await editor(`Kembali ${me}`), typed = `Belum tersimpan, ${me}`;
    u.answer = answer;
    await u.page.locator('#q-explanation').fill(typed);
    while (!u.puts.length) await sleep(50);
    await sleep(200);
    u.me = me;
    await u.back();
    if (me === 'diam') {
      await sleep(1000);
      is('diam: a text while waiting', [await u.has('Memuat…'), await u.seen()], [true, false]);
    }
    await u.page.getByText(says).and(u.page.getByRole('alert')).last().waitFor({ timeout: 9500 });
    is(`${me}: nothing to see or reach`, await u.shut(), shut);
    await u.shot(`kembali-${me}`);
    u.answer = null;
    u.me = A;
    if (me === 'putus') await u.page.evaluate(() => void window.dispatchEvent(new Event('online')));
    else if (me === null) {
      const link = u.page.getByRole('link', { name: 'Masuk di tab baru' });
      is('logged out: logging in opens beside this page', [await link.getAttribute('target'), await link.getAttribute('href')], ['_blank', '/host?daftar']);
      await u.page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange'))); // kembali dari tab itu
    } else await u.click('Coba lagi');
    await u.page.locator('#q-text').waitFor({ timeout: 3000 });
    is(`${me}: the text is still there`, await u.value('q-explanation'), typed);
    await u.saved(4000);
    is(`${me}: and saved by itself`, (await stored(u.quiz))[0].explanation, typed);
    await u.page.close();
  }

  // Akun lain dengan tulisan yang belum tersimpan: tulisan itu tidak boleh tampil. Dialog yang masih terbuka tidak menghalangi layar ini.
  const v = await editor('Kembali akun lain');
  v.answer = refuse(409, 'quiz_changed');
  await v.page.locator('#q-explanation').fill('Rahasia A');
  await v.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await v.click('Buka versi terbaru');
  v.me = 'putus';
  await v.back();
  await v.page.getByText(/Server Khuizzz tidak menjawab/).waitFor();
  is('an open dialog is hidden too', await v.page.getByRole('alertdialog').count(), 0);
  v.me = B;
  await v.click('Coba lagi');
  await v.page.locator('#q-explanation').waitFor();
  is('another account sees nothing of it', [await v.value('q-explanation'), await v.page.getByRole('alertdialog').count()], [complete[0].explanation, 0]);
  await v.page.close();
});

await run('Kuis diubah di jendela lain', async () => {
  const id = await newQuiz('Konflik', complete), t = await screen(id, 'phone');
  const theirs = complete.map((x, i) => (i === 0 ? { ...x, text: 'Versi jendela lain' } : x)).slice(0, 4);
  await t.page.locator('ol button').first().click();
  await t.see('Soal 1 dari 5');
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: theirs });
  t.expected = true; // 409
  await t.page.locator('#q-explanation').fill('Tulisanku sendiri');
  await t.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await t.shotTop('hp-konflik');
  is('the status says so', await t.status(), 'Belum tersimpan');
  await sleep(6000);
  is('no more saves', t.puts.length, 1);
  await t.click('Buka versi terbaru');
  is('asks first', await t.has('Perubahan yang belum tersimpan di halaman ini hilang.'));
  await t.click('Batal');
  // Setengah berhasil: kuis barunya dibuat, tetapi menyimpan soalnya gagal.
  t.answer = 'putus';
  await t.click('Simpan sebagai kuis baru');
  await t.page.getByText(/Server Khuizzz tidak menjawab/).waitFor();
  const count = (await send('GET', '/api/quizzes')).quizzes.length;
  t.answer = null;
  await t.click('Simpan sebagai kuis baru');
  await t.see('Tulisanmu sekarang ada di kuis baru');
  const { quizzes } = await send('GET', '/api/quizzes'), copy = quizzes[0];
  made.push(copy.id);
  is('trying again makes no second quiz', [quizzes.length, copy.title], [count, `Salinan Konflik ${stamp}`]);
  is('my version is in the new quiz', [(await stored(copy.id))[0].explanation, (await stored(copy.id)).length], ['Tulisanku sendiri', 5]);
  is('theirs is untouched', (await stored(id))[0].text, 'Versi jendela lain');
  is('a reload would open the new quiz', new URL(t.page.url()).search, `?edit=${copy.id}`);
  await t.page.locator('#q-explanation').fill('Lanjut di kuis baru');
  await sleep(200);
  await t.saved();
  is('and saving goes on there', (await stored(copy.id))[0].explanation, 'Lanjut di kuis baru');
  await t.page.goBack();
  await sleep(300);
  is('also after the back button', new URL(t.page.url()).search, `?edit=${copy.id}`);
  await t.page.close();

  const u = await screen(id);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: complete });
  u.expected = true;
  await u.page.locator('#q-explanation').fill('Akan dibuang');
  await u.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await u.shotTop('konflik');
  await u.click('Buka versi terbaru');
  await u.click('Buang perubahanku');
  await u.see('Ini versi terbaru dari jendela lain.');
  is('the newest version is open', [(await u.rows()).length, await u.value('q-explanation'), await u.status()], [5, complete[0].explanation, 'Tersimpan']);
  await sleep(2500);
  is('and nothing was overwritten', await stored(id), complete);
  await u.page.close();
});

await run('Kuis dihapus di jendela lain', async () => {
  const id = await newQuiz('Terhapus', complete), t = await screen(id);
  await send('DELETE', `/api/quizzes/${id}`);
  t.expected = true;
  await t.page.locator('#q-explanation').fill('Masih ada');
  await t.see('Kuis ini tidak ada lagi.', 9000);
  await t.shotTop('terhapus');
  await t.click('Simpan sebagai kuis baru');
  await t.see('Tulisanmu sekarang ada di kuis baru');
  const copy = (await send('GET', '/api/quizzes')).quizzes[0].id;
  made.push(copy);
  is('nothing is lost', (await stored(copy))[0].explanation, 'Masih ada');
  await t.page.close();
  const gone = await screen(null);
  gone.expected = true;
  await gone.open(`/host?edit=${id}`);
  await gone.see('Kuis ini tidak ada.');
  await gone.shot('tidak-ada');
  await gone.open('/host?edit=0');
  await gone.see('Kuis ini tidak ada.');
  is('the sample has no editor', await gone.page.locator('textarea').count(), 0);
  await gone.page.close();
});

await run('Koneksi putus dan jawaban server hilang', async () => {
  const id = await newQuiz('Putus', complete), t = await screen(id);
  t.answer = 'hilang';
  await t.page.locator('#q-explanation').fill('Satu');
  await t.see('Server Khuizzz tidak menjawab.', 6000);
  await t.shotTop('putus');
  is('it arrived all the same', (await stored(id))[0].explanation, 'Satu');
  await t.page.locator('#q-explanation').fill('Dua');
  t.answer = null;
  await t.saved(15_000);
  is('repeated first, then the newer text, without a conflict', [t.puts.map((p) => p.questions[0].explanation), (await stored(id))[0].explanation], [['Satu', 'Satu', 'Dua'], 'Dua']);
  t.answer = refuse(503, 'failed');
  await t.page.locator('#q-explanation').fill('Tiga');
  await t.see('Server Khuizzz sedang bermasalah.', 9000);
  t.answer = null;
  await t.click('Coba sekarang');
  await t.saved();
  is('trying now works', (await stored(id))[0].explanation, 'Tiga');
  await t.page.close();
});

await run('Sesi masuk habis', async () => {
  const id = await newQuiz('Sesi', complete), t = await screen(id, 'phone');
  t.answer = refuse(401, 'login_required');
  await t.page.locator('ol button').nth(2).click();
  await t.page.locator('#q-explanation').fill('Jangan hilang');
  await t.see('Sesi masukmu sudah berakhir.', 9000);
  await t.shotTop('hp-sesi');
  is('the way to log in opens beside this page', await t.page.getByRole('link', { name: 'Masuk di tab baru' }).getAttribute('target'), '_blank');
  await t.click('Semua soal');
  const row = await t.page.locator('ol button').nth(2).getAttribute('id');
  is('back at the list, focus on the question', await soon(t.focus, row), row);
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  is('leaving warns', await t.has('Kalau keluar sekarang'));
  await t.shot('hp-keluar');
  await t.click('Tetap di sini');
  await t.click('Lanjutkan menyimpan');
  await sleep(300);
  is('still not logged in: still said', await t.has('Sesi masukmu sudah berakhir.'));
  t.answer = null;
  await t.click('Lanjutkan menyimpan');
  await t.saved();
  is('saved after logging in', (await stored(id))[2].explanation, 'Jangan hilang');
  await t.page.locator('ol button').first().click();
  t.answer = refuse(403, 'not_host');
  await t.page.locator('#q-explanation').fill('Akun lain');
  await t.see('Akun yang sedang masuk belum bisa menyimpan kuis.', 9000);
  await t.click('Semua soal');
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  t.answer = null;
  await t.click('Keluar tanpa menyimpan');
  await t.page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  await sleep(300);
  is('leaving without saving is respected', [(await stored(id))[0].explanation, t.dialogs], [complete[0].explanation, []]);
  await t.page.close();
});

await run('Isi yang tidak bisa disimpan', async () => {
  const id = await newQuiz('Batas', complete), t = await screen(id, 'phone');
  await t.page.locator('ol button').nth(2).click();
  await t.page.locator('#q-explanation').fill('a'.repeat(2001));
  await t.see('Kelebihan 1 karakter.');
  await sleep(2500);
  is('too long: nothing is sent', t.puts.length, 0);
  is('and tied to its field', await t.page.locator('#q-explanation').evaluate((e) => [e.getAttribute('aria-invalid'), e.getAttribute('aria-describedby')]), ['true', 'q-explanation-note']);
  await t.click('Semua soal');
  await t.shot('hp-terlalu-panjang');
  await t.click('Perbaiki soal 3');
  await sleep(200);
  is('goes to the field', await soon(t.focus, 'q-explanation'), 'q-explanation');
  await t.page.locator('#q-explanation').fill('Pendek');
  await t.saved();
  is('saves again by itself', (await stored(id))[2].explanation, 'Pendek');
  // Terlalu besar, dan aturan yang salah: ditirukan, karena isinya tidak bisa dibuat lewat layar.
  t.answer = refuse(413, 'quiz_too_large');
  await t.page.locator('#q-explanation').fill('Besar sekali');
  await t.see('Kuis ini terlalu besar.', 9000);
  await t.shotTop('hp-terlalu-besar');
  t.answer = null;
  await t.page.locator('#q-explanation').fill('Kecil');
  await sleep(200);
  await t.saved();
  is('a change is enough to go on', (await stored(id))[2].explanation, 'Kecil');
  await t.page.close();

  const u = await screen(id);
  u.answer = refuse(422, 'questions_invalid', { issues: [{ question: 2, code: 'setting_invalid', setting: 'time_limit' }] });
  await u.page.locator('#q-explanation').fill('Aturan');
  await u.click('Perbaiki soal 2');
  await sleep(200);
  is('shows the wrong setting', [await soon(u.focus, 'q-setting'), await u.has('Aturan khusus soal ini tidak bisa dipakai: batas waktu.')], ['q-setting', true]);
  await u.shot('aturan-salah');
  is('the page ends with its scene', await u.page.evaluate(() => document.documentElement.scrollHeight - document.querySelector('[data-editor]').offsetHeight), 0);
  u.answer = null;
  await u.click('Lepas aturan ini');
  await u.saved();
  is('saved without it', [(await stored(id))[1].settings, (await stored(id))[0].explanation], [undefined, 'Aturan']);
  await u.page.close();

  // Jenis soal dari server yang lebih baru: semuanya tetap ada.
  const strange = q('Jelaskan graf', ['a', 'b', 'c'], 2, { type: 'essay', rubric: ['x'], settings: { time_limit: 45 } });
  const v = await screen(null);
  await v.page.route('**/api/quizzes/*/questions', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const res = await route.fetch(), body = await res.json();
    return route.fulfill({ response: res, json: { ...body, questions: [strange, ...body.questions], issues: [{ question: 1, code: 'type_unknown' }] } });
  });
  await v.open(`/host?edit=${id}`);
  await v.see('Jenis soal ini tidak bisa dimainkan.');
  await v.shot('jenis-tidak-dikenal');
  is('no change, no complaint', await v.status(), 'Tersimpan');
  await v.page.getByText('Pilihan ganda', { exact: true }).click();
  is('a known type keeps the options', [await v.checked(), await v.value('q-option-3')], ['b', 'c']);
  v.answer = refuse(422, 'questions_invalid', { issues: [] });
  await sleep(2600);
  is('fields that this page does not know go back', v.puts[0]?.questions[0], { ...strange, type: 'multiple_choice' });
  await v.page.close();
});

await run('HP', async () => {
  const id = await newQuiz('HP', unfinished), t = await screen(id, 'phone');
  await t.shot('hp-daftar');
  is('says what is unfinished', [await t.has('5 soal, 2 belum selesai. Kuis belum bisa dimainkan.'), await t.has('Belum ada: pertanyaan dan pilihan B')], [true, true]);
  const small = () => t.page.evaluate(() => [...document.querySelectorAll('main button,header button,header a,main label:has(input)')].filter((e) => e.checkVisibility()).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.outerHTML.slice(0, 90)));
  is('list: targets of 44 px', await small(), []);
  await t.page.locator('ol button').nth(4).click();
  await t.see('Soal 5 dari 5');
  await t.shot('hp-soal');
  is('question: targets of 44 px', await small(), []);
  is('no sideways scroll', await t.page.evaluate(() => document.documentElement.scrollWidth), 360);
  await t.page.reload();
  await t.see('Soal 5 dari 5');
  is('a reload stays at the question', await t.page.locator('#q-text').isVisible());
  await t.page.goBack();
  await sleep(300);
  is('the back button returns to the list', [await t.page.locator('nav').isVisible(), await t.page.locator('#q-text').isVisible(), new URL(t.page.url()).pathname], [true, false, '/host']);
  await t.page.goForward();
  await sleep(300);
  is('and forward to the question', await t.page.locator('#q-text').isVisible());
  await t.page.goBack();
  await sleep(300);
  const box = (i) => t.page.locator('ol > li > span[aria-hidden]').nth(i).boundingBox();
  await t.page.evaluate(() => window.scrollTo(0, 0));
  const a = await box(0), b = await box(1), touch = await t.page.context().newCDPSession(t.page), x = a.x + 20, from = a.y + a.height / 2, to = b.y + b.height - 5;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: from }] });
  for (let i = 1; i <= 5; i++) { await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: from + ((to - from) * i) / 5 }] }); await sleep(50); }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(100);
  is('touch drag', (await t.rows())[0], unfinished[1].text);
  await t.page.close();
  const dark = await screen(id, 'phone', true);
  await dark.shot('hp-daftar-gelap');
  await dark.page.close();
});

await run('Kuis saya dan halaman awal', async () => {
  const id = await newQuiz('Awal', unfinished), empty = await newQuiz('Kosong', []), t = await screen(null);
  await t.open('/host');
  is('the editor is one click away', [await t.page.getByRole('link', { name: `Edit soal Awal ${stamp}` }).getAttribute('href'), await t.page.getByRole('link', { name: `Tulis soal Kosong ${stamp}` }).getAttribute('href')], [`/host?edit=${id}`, `/host?edit=${empty}`]);
  if (contract) is('[kontrak] the list shows unfinished questions', await t.page.locator('li', { hasText: `Awal ${stamp}` }).getByText('2 soal belum selesai').isVisible());
  await t.shot('kuis-saya');
  await t.open(`/host?kuis=${empty}`);
  await t.see('Kuis ini belum punya soal');
  is('an empty quiz offers writing', await t.page.getByRole('link', { name: 'Tulis soal pertama' }).getAttribute('href'), `/host?edit=${empty}`);
  if (contract) {
    await t.open(`/host?kuis=${id}`);
    await t.see('Kuis ini belum bisa dimainkan. 2 dari 5 soal belum selesai.');
    is('[kontrak] the start page says what is missing', await t.page.locator('main li').allInnerTexts().then((all) => all.map((s) => s.replace(/\s+/g, ' '))), ['Soal 3 Belum ada: jawaban benar', 'Soal 5 Belum ada: pertanyaan dan pilihan B']);
    is('[kontrak] and offers no game', await t.button('Buka ruang tunggu').count(), 0);
    await t.shot('belum-lengkap');
    // Selesai saat dibuka, lalu diubah di jendela lain sebelum ruangnya dibuka.
    const other = await newQuiz('Berubah', complete);
    await t.open(`/host?kuis=${other}`);
    await send('PUT', `/api/quizzes/${other}/questions`, { revision: (await send('GET', `/api/quizzes/${other}/questions`)).revision, questions: unfinished });
    t.expected = true; // 422
    await t.click('Buka ruang tunggu');
    await t.see('Kuis ini belum bisa dimainkan.');
    is('[kontrak] a quiz that changed meanwhile says so too', await t.page.locator('main li').count(), 2);
  }
  const ready = await newQuiz('Siap', complete);
  await t.open(`/host?kuis=${ready}`);
  is('a finished quiz offers both', [await t.button('Buka ruang tunggu').isVisible(), await t.page.getByRole('link', { name: 'Edit soal' }).isVisible()], [true, true]);
  await t.shot('siap');
  await t.open('/host?kuis=0');
  is('the sample cannot be edited', [await t.button('Buka ruang tunggu').isVisible(), await t.page.getByRole('link', { name: 'Edit soal' }).count()], [true, 0]);
  is('the answers are asked for only by the editor', t.asked.filter((a) => a.endsWith('/questions')), []);
  is('and stay out of the browser storage', await t.page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })), '{}');
  await t.page.close();
});

for (const id of new Set(made)) await api.fetch(`${base}/api/quizzes/${id}`, { method: 'DELETE' });
await browser.close();
if (!contract) console.log('LEWAT  pemeriksaan bertanda [kontrak]');
console.log(passed, 'ok');
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
