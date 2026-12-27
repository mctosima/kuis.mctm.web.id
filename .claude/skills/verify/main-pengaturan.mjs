#!/usr/bin/env node
// Mencoba halaman pengaturan kuis di aplikasi dan server aslinya. Server harus sudah menyala.
//   PW=<folder playwright-core> node main-pengaturan.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: mengubah tiap jenis pengaturan (termasuk mematikan satu), simpan otomatis, muat ulang, nilai yang salah tidak menahan yang benar,
// peringatan, kembalikan ke bawaan lalu urungkan, cari, pengaturan yang belum dikenal halaman, kuis diubah atau dihapus di jendela lain (juga saat yang dikirim salah), simpan sebagai
// kuis baru (juga dari editor soal, dengan pratinjau HP yang memakai aturan kuis itu), putus koneksi, server sibuk, sesi habis, permainan yang benar-benar memakai nilai baru, halaman awal tanpa kunci jawaban,
// kuis yang sedang berjalan tidak diambil alih (juga lewat tautan ke halaman awal), preset (pakai, urungkan, simpan, untuk kuis baru, ganti isi, ganti nama, hapus, dan yang gagal, juga saat dialognya sudah ditutup, dan bersama nomor ID), dan ukuran tombol di HP. Galat server yang sulit dibuat sungguhan (401, 503) ditirukan di jaringan.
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
/** Membaca sampai cocok, paling lama 3 detik; hasil terakhir dikembalikan untuk diperiksa. */
async function soon(read, want = true) {
  for (const end = Date.now() + 3000; ; await sleep(50)) {
    const got = await read();
    if (JSON.stringify(got) === JSON.stringify(want) || Date.now() > end) return got;
  }
}

const made = [], stamp = Date.now(), contexts = {};
async function context(kind) {
  return (contexts[kind] ??= await browser.newContext({
    locale: 'id-ID', ...(kind === 'phone' ? { viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 860 } }),
  }));
}
const api = (await context('laptop')).request;
async function send(method, path, data) {
  const res = await api.fetch(base + path, { method, data });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
}
async function newQuiz(name, settings, from = 0) {
  const { id } = await send('POST', '/api/quizzes', { title: `${name} ${stamp}`, from: from ?? undefined, settings });
  made.push(id);
  return id;
}
const read = (id) => send('GET', `/api/quizzes/${id}/settings`);
const stored = async (id) => (await read(id)).values;
const other = async (id, values) => send('PUT', `/api/quizzes/${id}/settings`, { revision: (await read(id)).revision, values }); // jendela lain
const questions = async (id) => (await send('GET', `/api/quizzes/${id}/questions`)).questions;
const quizzes = async () => (await send('GET', '/api/quizzes')).quizzes;

/** answer: menggantikan jawaban server untuk PUT. "putus" tidak sampai, "hilang" sampai tetapi jawabannya hilang, objek menolak. */
async function screen(id, kind = 'laptop') {
  const page = await (await context(kind)).newPage();
  const t = { page, puts: [], posts: 0, dialogs: [], expected: false, answer: null, post: null };
  page.on('pageerror', (e) => problems.push(`${kind}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !(t.expected && /Failed to load resource/.test(m.text())) && problems.push(`${kind}: ${m.text()}`));
  page.on('dialog', (d) => { t.dialogs.push(d.type()); void d.accept(); });
  const fail = async (route, how) => {
    if (!how) return route.fallback();
    t.expected = true;
    if (how === 'putus') return route.abort('internetdisconnected');
    if (how === 'hilang') { await route.fetch(); return route.abort('connectionreset'); }
    return route.fulfill({ status: how.status, json: { error: how.error } });
  };
  await page.route('**/api/quizzes/*/settings', (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    t.puts.push(route.request().postDataJSON().values);
    return fail(route, t.answer);
  });
  await page.route('**/api/quizzes', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    t.posts++;
    const how = t.post;
    t.post = null;
    return fail(route, how);
  });
  t.button = (name) => page.getByRole('button', { name, exact: true });
  t.click = (name) => t.button(name).click();
  t.link = (name) => page.getByRole('link', { name, exact: true });
  t.has = (text) => page.getByText(text).first().isVisible();
  t.see = (text, timeout = 9000) => page.getByText(text).first().waitFor({ timeout });
  t.field = (key) => page.locator(`[id="s-${key}"]`);
  t.row = (key) => page.locator(`[data-setting="${key}"]`);
  t.more = () => page.locator('#more').click();
  t.focus = () => page.evaluate(() => document.activeElement.id);
  t.status = () => page.locator('header:not([data-preview] *)').last().innerText().then((s) => s.split('\n').at(-1).trim());
  t.saved = async () => { await sleep(150); await page.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 }); };
  /** Waktu di pratinjau HP pada editor soal. */
  t.clock = () => page.locator('[data-preview]:visible [role=timer]').evaluate((e) => [...e.childNodes].map((n) => n.data ?? '').join(''));
  t.shot = (name, options) => page.screenshot({ path: join(out, `pengaturan-${name}.png`), ...options });
  t.open = async (address) => { await page.goto(base + address); await page.locator('h1').first().waitFor(); };
  if (id !== null) await t.open(`/host?atur=${id}`);
  return t;
}
async function run(name, work) {
  console.log(`-- ${name}`);
  try { await work(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log('FAIL', name, e.message.split('\n').slice(0, 6).join('\n')); }
}

await run('Mengubah, memuat ulang, dan memainkan', async () => {
  const id = await newQuiz('Ubah'), t = await screen(id);
  is('normal text size', await t.page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
  is('starts with the defaults', [await t.status(), await t.has('Semua masih memakai aturan bawaan.'), await t.row('add_time_step').isVisible()], ['Tersimpan', true, false]);
  await t.shot('laptop');
  await t.field('confidence.enabled').click();
  await t.field('time_limit').fill('75');
  await t.field('revote.scoring').selectOption('last');
  await t.more();
  is('a setting that does nothing now says why', await t.has('Tidak dipakai selama “Tanya keyakinan” mati.'));
  is('and has no control', await t.field('confidence.levels').count(), 0);
  await t.field('points.correct').fill('1.250');
  await t.field('points.wrong').fill('−50');
  await t.field('auto_advance').click();
  await t.field('discussion.prompt').fill('Ayo bandingkan alasanmu');
  await t.saved();
  const want = { 'confidence.enabled': false, 'time_limit': 75, 'revote.scoring': 'last', 'points.correct': 1250, 'points.wrong': -50, 'auto_advance': 10, 'discussion.prompt': 'Ayo bandingkan alasanmu' };
  const sorted = (o) => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1));
  is('all of it is stored', sorted(await stored(id)), sorted(want));
  is('changed ones are marked', [await t.has('7 diubah dari bawaan'), await t.row('time_limit').getByText('Diubah. Bawaannya 30 detik.').isVisible()], [true, true]);
  await t.page.reload();
  await t.more();
  is('and still there after a reload', [await t.field('confidence.enabled').isChecked(), await t.field('time_limit').inputValue(), await t.field('revote.scoring').inputValue(), await t.field('points.wrong').inputValue(), await t.field('discussion.prompt').inputValue()],
    [false, '75', 'last', '−50', 'Ayo bandingkan alasanmu']);
  is('the change alone sends nothing', t.dialogs, []);

  await t.link('Halaman awal kuis').click();
  await t.see('Diubah dari bawaan: Tanya keyakinan (mati), Poin jawaban benar (1.250 poin), Poin jawaban salah (−50 poin), dan 4 lainnya.');
  is('the start page has the new rules and a way back', [await t.has('75 detik per soal'), await t.link('Pengaturan').getAttribute('href')], [true, `/host?atur=${id}`]);
  await t.shot('halaman-awal');
  await t.click('Buka ruang tunggu');
  await t.button('Tutup ruang').waitFor();

  // Pemain sungguhan: soal pemanasan memakai 75 detik dan tidak menanyakan keyakinan.
  const phone = await screen(null, 'phone');
  const code = await t.page.evaluate(() => JSON.parse(localStorage.getItem('kuis:host'))[0].code), frames = [];
  phone.page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => frames.push(JSON.parse(payload))));
  await phone.open(`/?kode=${code}`);
  if (!(await phone.page.getByLabel('Kode').inputValue())) await phone.page.getByLabel('Kode').fill(code);
  await phone.page.getByLabel('Nama panggilan').fill('Rani');
  await phone.page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await phone.see('Kamu sudah masuk.');

  // Halaman pengaturan di jendela lain tidak mengambil alih kuis yang berjalan, dan tidak mengubahnya.
  const beside = await screen(id);
  await beside.field('time_limit').fill('20');
  await beside.saved();
  is('the settings open beside a running game', [await beside.page.locator('#title').isVisible(), await t.button('Tutup ruang').isVisible()], [true, true]);
  // Begitu juga tautannya ke halaman awal kuis (K-079): halaman itu hanya menawarkan kuis yang berjalan, di samping ringkasan dan tautan pengaturan.
  const resume = beside.link('Lanjutkan kuis yang berjalan'), kept = async () => { await sleep(500); return [await t.button('Tutup ruang').isVisible(), await t.has('Kuis ini dibuka di jendela lain.'), await beside.button('Tutup ruang').isVisible()]; };
  await beside.link('Halaman awal kuis').click();
  await resume.waitFor();
  is('its link to the start page offers the running game', [new URL(beside.page.url()).search, await beside.has(/^Diubah dari bawaan: /), await beside.link('Pengaturan').isVisible(), await beside.button('Buka ruang tunggu').isVisible()], [`?kuis=${id}`, true, true, true]);
  is('and does not take it over', await kept(), [true, false, false]);
  await beside.shot('halaman-awal-berjalan');
  // Pengaturan yang rusak (dari versi lama) ditirukan: perbaikannya dan kuis yang berjalan sama-sama bisa dibuka.
  beside.expected = true;
  await beside.page.route(`**/api/quizzes/${id}`, (route) => route.fulfill({ status: 422, json: { error: 'quiz_invalid', detail: 'x' } }));
  await beside.page.reload();
  await resume.waitFor();
  is('a quiz with broken settings offers both ways on', [await beside.link('Perbaiki pengaturan').getAttribute('href'), await kept()], [`/host?atur=${id}`, [true, false, false]]);
  await beside.shot('halaman-awal-rusak-berjalan');
  await beside.page.close();
  await t.page.keyboard.press('Space');
  await phone.see('Canberra');
  const question = await soon(async () => frames.findLast((f) => f.phase === 'question') !== undefined).then(() => frames.findLast((f) => f.phase === 'question'));
  is('the game uses the changed time, also after another change', question.remaining_ms > 60_000 && question.remaining_ms <= 75_000);
  is('and asks for no confidence', question.levels ?? null, null);
  is('no answer before the reveal', frames.some((f) => f.phase === 'question' && f.reveal), false);
  await phone.page.getByText('Canberra').click();
  await phone.page.close();
  await t.page.close();

  // Di perangkat yang sibuk, isian berikutnya bisa disentuh sebelum halaman memindahkan fokus. Dulu ketikannya lalu masuk ke isian yang salah.
  const quick = await screen(await newQuiz('Cepat', { 'confidence.enabled': false }));
  await quick.more();
  await quick.page.evaluate(() => { document.getElementById('s-auto_advance').click(); document.getElementById('s-discussion.prompt').focus(); });
  await sleep(100);
  is('going on at once keeps the focus there', [await quick.focus(), await quick.field('auto_advance').inputValue()], ['s-discussion.prompt', '10']);
  await quick.page.evaluate(() => document.getElementById('s-auto_advance-none').click());
  await quick.field('auto_advance').click();
  is('otherwise it goes to the new number', await soon(quick.focus, 's-auto_advance'), 's-auto_advance');
  await quick.saved();
  await quick.page.close();
});

await run('Nilai yang salah', async () => {
  const id = await newQuiz('Salah', { time_limit: 45 }), t = await screen(id);
  await t.field('time_limit').fill('4');
  await t.field('leaderboard.show').selectOption('at_end');
  await t.see('Isi angka bulat 5 sampai 600 detik.');
  is('the good one is saved, the bad one is not', await stored(id), { 'leaderboard.show': 'at_end', 'time_limit': 45 });
  is('and is not called saved', [await t.status(), await t.field('time_limit').inputValue()], ['1 belum tersimpan', '4']);
  is('the message belongs to its field', await t.field('time_limit').evaluate((e) => [e.getAttribute('aria-invalid'), document.getElementById(e.getAttribute('aria-describedby').split(' ').at(-1)).textContent]), ['true', 'Isi angka bulat 5 sampai 600 detik.']);
  await t.shot('nilai-salah');
  await t.click('1 belum tersimpan');
  is('the status leads to it', await soon(t.focus, 's-time_limit'), 's-time_limit');
  await t.link('Kuis saya').click();
  await t.see('Ada pengaturan yang belum tersimpan');
  await t.click('Tetap di sini');
  await t.field('time_limit').fill('');
  await sleep(5500);
  is('an empty number is no number', [await t.status(), (await stored(id)).time_limit], ['1 belum tersimpan', 45]);
  await t.field('time_limit').fill('50');
  await t.saved();
  await t.more();
  await t.field('discussion.suggest_min').fill('80');
  await t.see('Tidak boleh lebih besar dari “Sarankan diskusi sampai”.');
  is('a pair the wrong way round is marked on both sides', await t.has('Tidak boleh lebih kecil dari “Sarankan diskusi mulai dari”.'));
  await t.field('discussion.suggest_max').fill('90');
  await t.saved();
  is('and saved once it is right', await stored(id), { 'discussion.suggest_max': 90, 'discussion.suggest_min': 80, 'leaderboard.show': 'at_end', 'time_limit': 50 });
  await t.field('leaderboard.size').fill('99');
  await t.see('Isi angka bulat 3 sampai 20.');
  await t.page.evaluate(() => void (location.href = '/host?daftar'));
  await sleep(500);
  is('closing the page warns about it', t.dialogs, ['beforeunload']);
  await t.page.close();
});

await run('Tingkat keyakinan dan peringatan', async () => {
  const id = await newQuiz('Tingkat'), t = await screen(id);
  await t.more();
  const row = t.row('confidence.levels'), texts = () => row.locator('li p').allInnerTexts();
  is('says when each level pays', await texts(), ['Paling untung kalau peluang benarmu di bawah 40%', 'Paling untung kalau peluang benarmu 40–67%', 'Paling untung kalau peluang benarmu di atas 67%']);
  is('no warning at first', await t.page.locator('[data-warning]').count(), 0);
  await t.page.getByLabel('Tingkat 3: Salah').fill('0');
  await t.page.getByLabel('Tingkat 2: Salah').fill('0');
  await t.see('“Ragu” dan “Cukup yakin” tidak pernah menjadi pilihan paling untung');
  is('guessing pays', await t.has('Asal menebak dengan “Yakin” sudah paling untung'));
  await t.field('discussion.show_distribution').click();
  await t.see('Peserta cenderung pindah ke jawaban terbanyak');
  await t.saved();
  is('warnings never block', Object.keys(await stored(id)), ['confidence.levels', 'discussion.show_distribution']);
  await row.scrollIntoViewIfNeeded();
  await t.shot('peringatan');
  await t.click('Hapus tingkat Cukup yakin');
  is('two levels cannot become one', await t.page.getByRole('button', { name: /^Hapus tingkat/ }).count(), 0);
  await t.click('Urungkan');
  is('undo brings it back', await t.page.getByLabel('Tingkat 2: Nama').inputValue(), 'Cukup yakin');
  await t.click('Tambah tingkat');
  is('focus on the name of a new level', await soon(t.focus, 's-confidence.levels-4-label'), 's-confidence.levels-4-label');
  await t.page.keyboard.type('ragu');
  await t.see('Nama ini sudah dipakai tingkat lain.');
  is('until then the stored levels stay', (await stored(id))['confidence.levels'].length, 3);
  is('no advice about the stored levels while these are refused', await row.locator('[data-warning]').count(), 0);
  await t.page.getByLabel('Tingkat 4: Nama').fill('Yakin sekali');
  await t.saved();
  is('four levels', (await stored(id))['confidence.levels'].map((l) => l.label), ['Ragu', 'Cukup yakin', 'Yakin', 'Yakin sekali']);
  // Soal pemanasan.
  await t.page.getByRole('button', { name: /^Ubah soal/ }).click();
  await t.click('Hapus pilihan C'); // yang benar
  await t.see('Lengkapi soal ini dulu.');
  is('an unfinished warm-up is not stored', 'warmup.question' in (await stored(id)), false);
  await t.page.locator('#q-text').fill('Ibu kota Jawa Barat?');
  await t.page.locator('#q-option-1').fill('Bandung');
  await t.page.locator('#q-correct-1').check();
  await t.saved();
  const { text, correct, options } = (await stored(id))['warmup.question'];
  is('a finished one is', [text, correct, options], ['Ibu kota Jawa Barat?', 1, ['Bandung', 'Melbourne', 'Perth']]);
  const info = JSON.stringify(await send('GET', `/api/quizzes/${id}`));
  is('and the start page never gets it', /Bandung|Jawa Barat/.test(info), false);
  await t.page.close();
});

await run('Kembalikan ke bawaan dan cari', async () => {
  const values = { 'add_time_step': 20, 'podium.enabled': false, 'time_limit': null }, id = await newQuiz('Bawaan', values), t = await screen(id);
  is('no limit is a checkbox', [await t.field('time_limit').isChecked(), await t.field('time_limit').getAttribute('type')], [true, 'checkbox']);
  await t.click('Kembalikan ke bawaan');
  is('everything is back, with a way to undo', [await soon(t.focus, 'undo'), await t.has('Semua masih memakai aturan bawaan.')], ['undo', true]);
  await t.saved();
  is('also on the server', await stored(id), {});
  await t.field('time_limit').fill('40');
  await t.click('Urungkan');
  await t.saved();
  is('undo after saving keeps what was typed since', await stored(id), { ...values, time_limit: 40 });
  await t.click('Kembalikan ke bawaan: Batas waktu');
  await t.saved();
  is('one can be reset alone', await stored(id), { 'add_time_step': 20, 'podium.enabled': false });
  await t.more();
  const shown = () => t.page.locator('#advanced [data-setting]').evaluateAll((all) => all.map((e) => e.dataset.setting));
  await t.page.getByLabel('Cari pengaturan').fill('peringkat HP');
  is('search', await shown(), ['phone.show_rank']);
  await t.page.getByLabel('Cari pengaturan').fill('batas waktu');
  is('says what is above', [await shown(), await t.button('Batas waktu').isVisible()], [['speed_bonus.max', 'revote.time_limit'], true]);
  await t.shot('cari');
  await t.click('Batas waktu');
  is('and goes there', await soon(t.focus, 's-time_limit'), 's-time_limit');
  await t.page.getByLabel('Cari pengaturan').fill('zzz');
  is('nothing found', await t.has('Tidak ada pengaturan yang cocok.'));
  await t.page.close();
});

await run('Pengaturan baru muncul tanpa mengubah halaman', async () => {
  const id = await newQuiz('Baru'), t = await screen(null);
  const of = (key, type, more) => ({ key: `baru.${key}`, group: 'time', label: `Baru ${key}`, type, ...more });
  const fresh = [
    of('bool', 'bool', { default: false, warn: { when: true, text: 'Awas.' } }), of('int', 'int', { min: 1, max: 9, default: 3, unit: 'kuda' }), of('null', 'int', { min: 1, max: 9, default: null, null_label: 'Bebas', start: 4 }),
    of('enum', 'enum', { values: [{ value: 'a', label: 'Topi' }, { value: 'b', label: 'Sepatu' }], default: 'a' }), of('text', 'text', { max: 50, default: 'Halo' }),
    of('levels', 'levels', { min: 0, max: 9, min_items: 2, max_items: 3, max_label: 9, default: [{ label: 'x', correct: 1, wrong: 0 }, { label: 'y', correct: 2, wrong: 0 }] }),
    of('question', 'question', { default: { type: 'true_false', text: 'Baru?', options: ['Ya', 'Tidak'], correct: 1, explanation: '' } }),
  ];
  await t.page.route('**/api/quizzes/*/settings', async (route) => {
    if (route.request().method() === 'PUT') { const { values } = route.request().postDataJSON(); t.puts.push(values); return route.fulfill({ json: { revision: 'x', problems: [], advice: [], ranges: [] } }); }
    const res = await route.fetch(), body = await res.json();
    return route.fulfill({ response: res, json: { ...body, settings: [...body.settings, ...fresh, of('lain', 'warna', { group: 'tidak ada', default: 1 })] } });
  });
  await t.open(`/host?atur=${id}`);
  await t.more();
  is('all are in their group', await t.page.locator('[aria-labelledby=group-time] [data-setting^="baru."]').count(), fresh.length);
  is('an unknown type says so', await t.row('baru.lain').innerText().then((s) => s.includes('belum bisa mengubah pengaturan ini')));
  await t.field('baru.bool').click();
  await t.field('baru.int').fill('5');
  await t.field('baru.null').click();
  await t.field('baru.enum').selectOption({ label: 'Sepatu' });
  await t.field('baru.text').fill('Hai');
  await t.page.locator('[id="s-baru.levels-1-label"]').fill('z');
  await t.row('baru.question').getByRole('button', { name: /^Ubah soal/ }).click();
  await t.page.locator('#q-correct-2').check();
  await t.saved();
  is('and all can be changed', t.puts.at(-1), {
    'baru.bool': true, 'baru.enum': 'b', 'baru.int': 5, 'baru.levels': [{ correct: 1, label: 'z', wrong: 0 }, { correct: 2, label: 'y', wrong: 0 }], 'baru.null': 4,
    'baru.question': { correct: 2, explanation: '', options: ['Ya', 'Tidak'], text: 'Baru?', type: 'true_false' }, 'baru.text': 'Hai',
  });
  await t.page.close();
});

await run('Diubah atau dihapus di jendela lain', async () => {
  const id = await newQuiz('Konflik'), t = await screen(id, 'phone');
  await other(id, { time_limit: 90 });
  t.expected = true;
  await t.field('leaderboard.show').selectOption('never');
  await t.see('Pengaturan kuis ini sudah diubah di jendela lain.');
  await t.shot('hp-konflik');
  is('nothing is overwritten', [await stored(id), await t.status()], [{ time_limit: 90 }, 'Belum tersimpan']);
  const before = (await quizzes()).length;
  t.post = 'hilang';
  await t.click('Simpan sebagai kuis baru');
  await t.see(/Server Khuizzz tidak menjawab/);
  await t.click('Simpan sebagai kuis baru');
  await t.see('Pengaturanmu sekarang ada di kuis baru');
  const all = await quizzes(), copy = all[0];
  made.push(copy.id);
  is('a lost answer makes no second quiz', [all.length - before, t.posts, copy.title, copy.questions], [1, 1, `Salinan Konflik ${stamp}`, 5]);
  is('mine is in the copy, theirs stays', [await stored(copy.id), await stored(id)], [{ 'leaderboard.show': 'never' }, { time_limit: 90 }]);
  await t.field('time_limit').fill('25');
  await t.saved();
  is('saving goes on in the copy', [new URL(t.page.url()).search, await stored(copy.id)], [`?atur=${copy.id}`, { 'leaderboard.show': 'never', 'time_limit': 25 }]);
  await t.page.close();

  const u = await screen(id);
  await other(id, { time_limit: 100 });
  u.expected = true;
  await u.field('time_limit').fill('33');
  await u.see('Pengaturan kuis ini sudah diubah di jendela lain.');
  await u.click('Buka versi terbaru');
  await u.click('Buang perubahanku');
  await u.see('Ini versi terbaru dari jendela lain.');
  is('the newest version is open', [await u.field('time_limit').inputValue(), await u.status()], ['100', 'Tersimpan']);
  // Mengubah soal di editor bukan konflik.
  await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: (await questions(id)).slice(1) });
  await u.field('time_limit').fill('35');
  await u.saved();
  is('editing the questions meanwhile is no conflict', [await stored(id), (await questions(id)).length], [{ time_limit: 35 }, 4]);
  await send('DELETE', `/api/quizzes/${id}`);
  await u.field('time_limit').fill('36');
  await u.see('Kuis ini tidak ada lagi.');
  await u.click('Simpan sebagai kuis baru');
  await u.see('Kuis baru itu belum punya soal.');
  const last = (await quizzes())[0];
  made.push(last.id);
  is('the settings of a deleted quiz are not lost', [last.questions, await stored(last.id)], [0, { time_limit: 36 }]);
  await u.open(`/host?atur=${id}`);
  await u.see('Kuis ini tidak ada.');
  await u.open('/host?atur=0');
  is('the sample has no settings screen', await u.has('Kuis ini tidak ada.'));
  await u.page.close();
});

await run('Nilai yang salah di halaman yang sudah lama terbuka', async () => {
  const id = await newQuiz('Lama'), t = await screen(id);
  await other(id, { time_limit: 90 });
  t.expected = true;
  await t.field('time_limit').fill('4');
  await t.see('Pengaturan kuis ini sudah diubah di jendela lain.');
  await t.field('time_limit').fill('45');
  await sleep(5500);
  is('the other window is not overwritten', [await stored(id), await t.field('time_limit').inputValue(), await t.status()], [{ time_limit: 90 }, '45', 'Belum tersimpan']);
  await t.page.close();

  // Jawaban yang hilang untuk satu nilai yang benar dan satu yang salah: ditanyakan, dan tidak ada ketikan yang hilang.
  const twice = await newQuiz('Hilang'), u = await screen(twice);
  // Yang salah dulu, supaya keduanya pasti terkirim bersama: pindah ke isian lain langsung menyimpan.
  await u.more();
  await u.field('leaderboard.size').fill('99');
  await u.see('Isi angka bulat 3 sampai 20.');
  u.answer = 'hilang';
  await u.field('time_limit').fill('41');
  await u.see('Server Khuizzz tidak menjawab.');
  u.answer = null;
  await u.click('Coba sekarang');
  await u.see('Pengaturan kuis ini sudah diubah di jendela lain.');
  is('a lost answer keeps what was typed', [await stored(twice), await u.field('time_limit').inputValue(), await u.field('leaderboard.size').inputValue()], [{ time_limit: 41 }, '41', '99']);
  await u.click('Simpan sebagai kuis baru');
  await u.see('Pengaturanmu sekarang ada di kuis baru');
  await u.see('Isi angka bulat 3 sampai 20.');
  const copy = (await quizzes())[0].id;
  made.push(copy);
  is('also in the copy', [await stored(copy), await u.field('leaderboard.size').inputValue(), await u.status()], [{ time_limit: 41 }, '99', '1 belum tersimpan']);
  await u.field('leaderboard.size').fill('9');
  await u.saved();
  is('where it can be put right', await stored(copy), { 'leaderboard.size': 9, 'time_limit': 41 });
  await u.page.close();
});

await run('Salinan dari editor soal membawa pengaturan', async () => {
  for (const gone of [false, true]) {
    const id = await newQuiz(`Editor ${gone}`, { time_limit: 45 }), t = await screen(null);
    await t.open(`/host?edit=${id}`);
    await t.page.locator('#q-explanation').waitFor();
    is('the preview has the time limit of the quiz', await t.clock(), '0:45');
    if (gone) await send('DELETE', `/api/quizzes/${id}`);
    else {
      await other(id, { time_limit: 60 });
      // Kembali dari tab lain, lalu dengan tombol kembali. Peristiwanya ditirukan: Playwright tidak menyembunyikan tab dan mematikan penyimpanan halaman.
      await t.page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')));
      is('changed in another tab: the preview follows', await soon(t.clock, '1:00'), '1:00');
      await other(id, { time_limit: 70 });
      await t.page.evaluate(() => { for (const name of ['pagehide', 'pageshow']) window.dispatchEvent(new PageTransitionEvent(name, { persisted: true })); });
      is('also after the back button', await soon(t.clock, '1:10'), '1:10');
      await other(id, { time_limit: 60 });
      await send('PUT', `/api/quizzes/${id}/questions`, { revision: (await send('GET', `/api/quizzes/${id}/questions`)).revision, questions: (await questions(id)).slice(1) });
    }
    t.expected = true;
    await t.page.locator('#q-explanation').fill('Punyaku');
    await t.see(gone ? 'Kuis ini tidak ada lagi.' : 'Kuis ini sudah diubah di jendela lain.');
    t.post = 'hilang';
    await t.click('Simpan sebagai kuis baru');
    await t.see(/Server Khuizzz tidak menjawab/);
    await t.click('Simpan sebagai kuis baru');
    await t.see('Tulisanmu sekarang ada di kuis baru');
    const copy = (await quizzes())[0].id;
    made.push(copy);
    is(gone ? 'the quiz is gone: with the settings that the editor knew' : 'with the settings of the quiz', [await stored(copy), (await questions(copy)).length, (await questions(copy))[0].explanation, t.posts], [{ time_limit: gone ? 45 : 60 }, 5, 'Punyaku', 1]);
    is('and the preview shows that of the copy', await soon(t.clock, gone ? '0:45' : '1:00'), gone ? '0:45' : '1:00');
    await t.link('Pengaturan kuis').click();
    await t.page.locator('#title').waitFor();
    is('the editor leads to the settings of the copy', new URL(t.page.url()).search, `?atur=${copy}`);
    await t.field('time_limit').fill('25');
    await t.link('Edit soal').click();
    await t.see('Soal 1 dari 5');
    is('changed there, the preview shows it', await t.clock(), '0:25');
    if (!gone) {
      await t.shot('pratinjau-salinan');
      await t.open(`/host?edit=${id}`);
      await t.page.locator('ol button').nth(1).click(); // soal tanpa batas waktu sendiri
      is('and the original keeps its own', [await t.clock(), await stored(id)], ['1:00', { time_limit: 60 }]);
    }
    await t.page.close();
  }
});

await run('Koneksi putus dan sesi habis', async () => {
  const id = await newQuiz('Putus'), t = await screen(id);
  t.answer = 'hilang';
  await t.field('time_limit').fill('41');
  await t.see('Server Khuizzz tidak menjawab.');
  await t.field('time_limit').fill('42');
  t.answer = null;
  await t.click('Coba sekarang');
  await t.saved();
  is('repeated first, then the newer value, without a conflict', [t.puts.map((p) => p.time_limit), await stored(id)], [[41, 41, 42], { time_limit: 42 }]);
  // Server sedang menangani terlalu banyak kuis (K-078): ketikan tetap ada dan dikirim lagi tanpa menekan apa pun.
  t.answer = { status: 503, error: 'failed' };
  await t.field('time_limit').fill('47');
  await t.see('Server Khuizzz sedang bermasalah.');
  await t.field('leaderboard.show').selectOption('never');
  is('a busy server keeps what was typed', [await t.field('time_limit').inputValue(), await t.status(), await stored(id)], ['47', 'Belum tersimpan', { time_limit: 42 }]);
  t.answer = null;
  await t.saved();
  is('and it is saved by itself', await stored(id), { 'leaderboard.show': 'never', 'time_limit': 47 });
  await t.field('leaderboard.show').selectOption('after_each');
  await t.saved();
  let busy = true;
  await t.page.route('**/api/quizzes/*/settings', (route) => (busy ? route.fulfill({ status: 503, json: { error: 'failed' } }) : route.fallback()));
  await t.page.reload();
  await t.button('Coba lagi').waitFor();
  busy = false;
  await t.click('Coba lagi');
  is('a page that could not open can be tried again', await soon(() => t.field('time_limit').inputValue().catch(() => null), '47'), '47');
  t.answer = { status: 401, error: 'login_required' };
  await t.field('time_limit').fill('43');
  await t.see('Sesi masukmu sudah berakhir.');
  await t.link('Edit soal').click();
  await t.see('Kalau keluar sekarang, perubahan itu hilang.');
  await t.click('Tetap di sini');
  t.answer = null;
  await t.click('Lanjutkan menyimpan');
  await t.saved();
  await t.field('time_limit').fill('44');
  await t.link('Edit soal').click();
  await t.see('Soal 1 dari 5');
  is('leaving saves first, to the page that was asked for', [await stored(id), new URL(t.page.url()).search, t.dialogs], [{ time_limit: 44 }, `?edit=${id}`, []]);
  await t.page.close();
});

await run('Nama tingkat terpanjang', async () => {
  const wide = { correct: 5000, wrong: -5000 };
  const id = await newQuiz('Panjang', { 'confidence.levels': ['W'.repeat(24), 'M'.repeat(24), 'Masih sangat ragu sekali', 'Q'.repeat(24)].map((label) => ({ label, ...wide })) });
  const t = await screen(null), phone = await screen(null, 'phone'), over = (s) => s.page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await t.open(`/host?kuis=${id}`);
  await t.button('Buka ruang tunggu').waitFor();
  is('the start page has no sideways scroll', await over(t), 0);
  await t.click('Buka ruang tunggu');
  await t.button('Tutup ruang').waitFor();
  const code = await t.page.evaluate(() => JSON.parse(localStorage.getItem('kuis:host'))[0].code);
  await phone.open(`/?kode=${code}`);
  if (!(await phone.page.getByLabel('Kode').inputValue())) await phone.page.getByLabel('Kode').fill(code);
  await phone.page.getByLabel('Nama panggilan').fill('Rani');
  await phone.page.getByRole('button', { name: 'Masuk', exact: true }).click();
  await phone.see('Kamu sudah masuk.');
  await t.page.keyboard.press('Space');
  await phone.page.getByText('Canberra').click();
  await phone.see('Seberapa yakin?');
  is('nor do the levels on a phone', await phone.page.evaluate(() => document.documentElement.scrollWidth), 360);
  await phone.shot('tingkat-panjang');
  is('nor the shared screen', await over(t), 0);
  await t.shot('tingkat-panjang-layar');
  await phone.page.getByRole('button', { name: /^WWW/ }).click();
  await phone.see('Jawabanmu');
  is('nor the chosen level', await phone.page.evaluate(() => document.documentElement.scrollWidth), 360);
  await phone.page.close();
  await t.page.close();
});

await run('HP', async () => {
  const id = await newQuiz('HP', { time_limit: 45, 'confidence.enabled': false }), t = await screen(id, 'phone');
  await t.shot('hp');
  await t.more();
  await t.page.getByRole('button', { name: /^Ubah soal/ }).click();
  is('no sideways scroll', await t.page.evaluate(() => document.documentElement.scrollWidth), 360);
  const small = await t.page.evaluate(() => [...document.querySelectorAll('main button, header button, header a, main a, main select, main input, main label:has(input)')].filter((e) => e.checkVisibility()).map((e) => (e.closest('label') ?? e)).filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 110)));
  is('targets of 44 px', [...new Set(small)], []);
  await t.click('Kembalikan ke bawaan');
  await soon(t.focus, 'undo');
  await t.page.evaluate(() => window.scrollTo(0, 1e6));
  await sleep(200);
  is('the undo notice covers nothing at the end', await t.page.evaluate(() => {
    const top = document.querySelector('[data-undo]').getBoundingClientRect().top;
    return [...document.querySelectorAll('main button, main input, main select')].filter((e) => e.checkVisibility() && e.getBoundingClientRect().bottom > top).length;
  }), 0);
  await t.saved();
  await t.open('/host?daftar');
  is('the list leads here', await t.link(`Pengaturan HP ${stamp}`).getAttribute('href'), `/host?atur=${id}`);
  await t.shot('hp-kuis-saya');
  await t.page.close();
});

const presets = async () => (await send('GET', '/api/presets')).own;
// Bagian ini menghapus semua preset, jadi hanya jalan bila belum ada: preset milik orang tidak boleh ikut terhapus.
const empty = (await presets()).length === 0;
is('no presets of somebody else on this server', empty);
if (empty) await run('Preset di laptop', async () => {
  const id = await newQuiz('Preset', { 'time_limit': 45, 'discussion.prompt': 'Ayo bahas' }), t = await screen(id);
  const line = () => t.page.locator('[data-preset] > p').innerText(), dialog = t.page.locator('dialog'), own = (name) => t.page.locator(`[data-own="${name}"]`);
  const names = [`Harian ${stamp}`, `Lain ${stamp}`], [mine, second] = names;
  const pick = async () => { await t.click('Pilih preset'); await dialog.waitFor(); };
  is('a mix of its own has no name', await soon(line, 'Preset: campuranmu sendiri'), 'Preset: campuranmu sendiri');

  // Dengan papan ketik saja: buka, tutup, buka, pakai, urungkan.
  await t.page.locator('#preset').focus();
  await t.page.keyboard.press('Enter');
  await dialog.waitFor();
  await t.page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  is('Escape goes back to the button', await soon(t.focus, 'preset'), 'preset');
  await t.page.keyboard.press('Enter');
  await t.button('Pakai preset Ujian singkat').focus();
  await t.page.keyboard.press('Enter');
  is('applying closes the dialog and offers to undo', [await soon(t.focus, 'undo'), await line(), await dialog.count()], ['undo', 'Preset: Ujian singkat', 0]);
  await t.saved();
  const quick = { 'confidence.enabled': false, 'discussion.enabled': false, 'discussion.prompt': 'Ayo bahas', 'join.student_id': 'required', 'leaderboard.show': 'never', 'podium.enabled': false, 'reveal.correct_answer': 'at_end', 'shuffle_options': 'per_player', 'warmup.enabled': false };
  is('its values are stored, the rest is reset, and the words of the host stay', await stored(id), quick);
  await t.page.keyboard.press('Enter');
  is('undo brings everything back', await soon(line, 'Preset: campuranmu sendiri'), 'Preset: campuranmu sendiri');
  await t.saved();
  is('also on the server', await stored(id), { 'discussion.prompt': 'Ayo bahas', 'time_limit': 45 });

  // Simpan, juga bila jawaban pertama hilang.
  t.expected = true;
  await pick();
  await t.click('Simpan preset');
  await t.see('Isi dulu nama presetnya.');
  const name = t.page.getByLabel('Nama preset');
  is('the message belongs to its field', await name.evaluate((e) => [e.getAttribute('aria-invalid'), document.getElementById(e.getAttribute('aria-describedby')).textContent]), ['true', 'Isi dulu nama presetnya.']);
  let how = 'hilang';
  await t.page.route('**/api/presets**', async (route) => {
    if (!how || route.request().method() === 'GET') return route.fallback();
    const now = how;
    how = null;
    if (now === 'hilang') { await route.fetch(); return route.abort('connectionreset'); }
    if (now === 'putus') return route.abort('internetdisconnected');
    return route.fulfill({ status: now.status, json: { error: now.error } });
  });
  await name.fill(mine);
  await t.page.locator('#preset-new').check();
  await t.click('Simpan preset');
  await t.see(/Server Khuizzz tidak menjawab/);
  is('a lost answer keeps what was typed', [await name.inputValue(), await t.page.locator('#preset-new').isChecked()], [mine, true]);
  how = { status: 401, error: 'login_required' };
  await t.click('Simpan preset');
  await t.see('Sesi masukmu sudah berakhir.');
  is('an expired login too, with a way to log in', [await name.inputValue(), await t.link('Masuk di tab baru').isVisible()], [mine, true]);
  await t.click('Simpan preset');
  await t.see(`Preset “${mine}” sudah disimpan.`);
  is('and trying again makes no second one', (await presets()).map((p) => [p.name, p.for_new, p.values]), [[mine, true, { 'discussion.prompt': 'Ayo bahas', 'time_limit': 45 }]]);
  is('it is the active one', [await own(mine).getByText('Sedang dipakai').isVisible(), await own(mine).getByText('Dipakai untuk kuis baru').isVisible(), await line()], [true, true, `Preset: ${mine}`]);
  await t.shot('preset');
  await t.click('Tutup');
  is('closing goes back to the button, also with the mouse', await soon(t.focus, 'preset'), 'preset');

  // Kuis baru mulai dengan preset itu; salinan tidak.
  const list = await screen(null);
  await list.open('/host?daftar');
  await list.click('Buat kuis');
  await list.page.getByLabel('Judul kuis').fill(`Dari preset ${stamp}`);
  await list.click('Buat dan tulis soal');
  await list.page.waitForURL(/edit=/);
  const fresh = Number(new URL(list.page.url()).searchParams.get('edit')), copy = await newQuiz('Salinan contoh');
  made.push(fresh);
  await list.open(`/host?atur=${fresh}`);
  is('a new quiz starts with it, a copy does not', [await list.field('time_limit').inputValue(), await stored(fresh), await stored(copy)], ['45', { 'discussion.prompt': 'Ayo bahas', 'time_limit': 45 }, {}]);
  await list.page.close();

  // Nama yang sudah dipakai, dan ganti isi.
  await t.field('time_limit').fill('75');
  await t.saved();
  is('the name goes when a setting changes', await line(), 'Preset: campuranmu sendiri');
  await pick();
  await name.fill(mine.toUpperCase());
  await t.click('Simpan preset');
  await t.see('Nama ini sudah dipakai preset lain');
  is('a taken name changes nothing', [(await presets())[0].values.time_limit, await name.inputValue()], [45, mine.toUpperCase()]);
  await name.fill(second);
  await t.click('Simpan preset');
  await t.see(`Preset “${second}” sudah disimpan.`);
  await t.click('Tutup');
  await t.field('time_limit').fill('80');
  await t.saved();
  await pick();
  await t.click(`Atur preset ${mine}`);
  await t.click('Ganti isinya');
  await t.see(`Ganti isi preset “${mine}”?`);
  await t.click('Batal');
  is('asked first', [(await presets())[0].values.time_limit, await soon(t.focus, `preset-manage-${(await presets())[0].id}`)], [45, `preset-manage-${(await presets())[0].id}`]);
  await t.click('Ganti isinya');
  await t.page.locator('[role=alertdialog]').getByRole('button', { name: 'Ganti isinya' }).click();
  await t.see(`Isi “${mine}” sudah diganti.`);
  is('replaced, and the quiz made with it stays', [(await presets())[0].values.time_limit, (await stored(fresh)).time_limit], [80, 45]);

  // Ganti nama dan tanda untuk kuis baru.
  await t.click(`Atur preset ${second}`);
  await t.click('Ganti nama');
  await t.page.getByLabel('Nama baru').fill(mine);
  await t.page.keyboard.press('Enter');
  await t.see('Nama ini sudah dipakai preset lain');
  is('the typed name stays', await t.page.getByLabel('Nama baru').inputValue(), mine);
  await t.page.getByLabel('Nama baru').fill(`Baru ${stamp}`);
  await t.page.keyboard.press('Enter');
  await t.see(`Namanya sekarang “Baru ${stamp}”.`);
  const [first, renamed] = await presets();
  is('renamed, and the focus is on its button', [renamed.name, await soon(t.focus, `preset-manage-${renamed.id}`)], [`Baru ${stamp}`, `preset-manage-${renamed.id}`]);
  await t.page.locator(`#preset-new-${renamed.id}`).click();
  await t.see(`Kuis baru mulai dengan “Baru ${stamp}”.`);
  is('only one is for new quizzes', [(await presets()).map((p) => p.for_new), await t.page.getByText('Dipakai untuk kuis baru').count()], [[false, true], 1]);
  how = 'putus';
  await t.page.locator(`#preset-new-${renamed.id}`).click();
  await t.see(/Server Khuizzz tidak menjawab/);
  is('a mark that failed goes back', await t.page.locator(`#preset-new-${renamed.id}`).isChecked());
  await t.page.locator(`#preset-new-${renamed.id}`).click();
  await t.see('Kuis baru mulai dengan aturan bawaan Khuizzz.');
  is('the mark can be taken off', (await presets()).map((p) => p.for_new), [false, false]);

  // Hapus, juga yang sudah dihapus di jendela lain.
  await t.click('Hapus');
  await t.page.locator('[role=alertdialog]').getByRole('button', { name: 'Hapus' }).click();
  await t.see(`Preset “Baru ${stamp}” sudah dihapus.`);
  is('deleted, and the focus is on the list', [(await presets()).map((p) => p.id), await soon(t.focus, 'own-presets')], [[first.id], 'own-presets']);
  await send('DELETE', `/api/presets/${first.id}`);
  await t.click(`Atur preset ${mine}`);
  await t.page.locator(`#preset-new-${first.id}`).click();
  await t.see('Preset ini tidak ada lagi.');
  is('gone from the list too', [await own(mine).count(), await stored(id)], [0, { 'discussion.prompt': 'Ayo bahas', 'time_limit': 80 }]);

  // Batas jumlah.
  const { own_max } = await send('GET', '/api/presets');
  for (let n = 0; n < own_max; n++) await send('POST', '/api/presets', { name: `Penuh ${n} ${stamp}`, values: {} });
  await name.fill('Satu lagi');
  await t.click('Simpan preset');
  await t.see(`Kamu sudah punya ${own_max} preset, paling banyak.`);
  is('the limit keeps the name', await name.inputValue(), 'Satu lagi');
  for (const p of await presets()) await send('DELETE', `/api/presets/${p.id}`);
  await t.click('Tutup');

  // Nilai yang ditolak server diperbaiki dulu. Preset yang belum bisa dimuat tidak menahan pengaturan.
  await t.field('time_limit').fill('4');
  await t.see('Isi angka bulat 5 sampai 600 detik.');
  await pick();
  is('a refused value comes first', [await t.has(/^Ada 1 pengaturan di halaman ini/), await t.button('Simpan preset').count(), await name.inputValue()], [true, 0, 'Satu lagi']);
  await t.click('Tunjukkan');
  is('and the dialog leads to it', await soon(t.focus, 's-time_limit'), 's-time_limit');
  await t.field('time_limit').fill('50');
  await t.saved();
  let down = true;
  await t.page.route('**/api/presets?*', (route) => (down ? route.fulfill({ status: 503, json: { error: 'failed' } }) : route.fallback()));
  await t.page.reload();
  await t.see('Preset belum bisa dimuat.');
  is('the settings work without presets', await t.field('time_limit').inputValue(), '50');
  down = false;
  await t.click('Coba lagi');
  is('and they can be loaded again', await soon(line, 'Preset: campuranmu sendiri'), 'Preset: campuranmu sendiri');
  await t.page.close();
});

if (empty) await run('Preset: dialog ditutup di tengah jalan', async () => {
  const name = `Kelas 7A ${stamp}`, preset = await send('POST', '/api/presets', { name, values: { time_limit: 60 }, for_new: false });
  const id = await newQuiz('Tutup', { 'time_limit': 60, 'discussion.prompt': 'Kata saya' }), t = await screen(id);
  const line = () => t.page.locator('[data-preset] > p').innerText(), dialog = t.page.locator('dialog'), onPage = t.page.locator('#preset-failed');
  const pick = async () => { await t.click('Pilih preset'); await dialog.first().waitFor(); };
  const shut = async () => { await t.click('Tutup'); await dialog.waitFor({ state: 'detached' }); };
  const confirm = (what) => t.page.locator('[role=alertdialog]').getByRole('button', { name: what }).click();
  const now = async () => (await presets()).find((p) => p.id === preset.id);
  const off = (what) => t.button(what).getAttribute('aria-disabled');
  /** Permintaan yang mengubah preset ditahan sampai go() dipanggil. */
  let sent = 0, go = null, how = null;
  await t.page.route('**/api/presets**', async (route) => {
    if (route.request().method() === 'GET') return route.fallback();
    sent++;
    const answer = how;
    await new Promise((r) => (go = r));
    return answer ? route.fulfill({ status: answer.status, json: { error: answer.error } }) : route.fallback();
  });
  t.expected = true;

  // Preset yang sedang dipakai belum punya tulisan pengajar.
  is('active without the words of the host', await soon(line, `Preset: ${name}`), `Preset: ${name}`);
  await pick();
  await t.click(`Atur preset ${name}`);
  is('and can still be given them', await t.button('Ganti isinya').isVisible());
  how = { status: 503, error: 'failed' };
  await t.click('Ganti isinya');
  await confirm('Ganti isinya');
  await soon(() => sent, 1);
  await shut();
  await pick();
  await t.click(`Atur preset ${name}`);
  is('still busy after reopening', [await off('Ganti isinya'), await off('Hapus'), await off('Simpan preset'), await t.has('Menyimpan…')], ['true', 'true', 'true', true]);
  await t.page.locator(`#preset-new-${preset.id}`).click();
  await t.page.locator('#preset-name').fill('Terburu-buru');
  await t.page.keyboard.press('Enter');
  await t.button('Hapus').click({ force: true });
  await sleep(200);
  is('no second change starts meanwhile', [sent, await t.page.locator('[role=alertdialog]').count()], [1, 0]);
  await shut();
  is('nothing is said before the answer', [await onPage.getAttribute('role'), await onPage.innerText()], ['status', '']);
  go();
  const failed = 'Belum tersimpan karena server sedang bermasalah. Coba lagi sebentar lagi.';
  is('a failure is said on the page', await soon(() => onPage.innerText(), `Preset “${name}”: ${failed}`), `Preset “${name}”: ${failed}`);
  await t.shot('preset-gagal');
  await pick();
  is('and in the dialog, with what was typed', [await t.page.locator(`#preset-note-${preset.id}`).innerText(), await onPage.innerText(), await t.page.locator('#preset-name').inputValue()], [failed, '', 'Terburu-buru']);
  is('nothing was changed', (await now()).values, { time_limit: 60 });
  await shut();
  is('once seen, it is gone from the page', await onPage.innerText(), '');

  // Pesan untuk preset baru ada di paling bawah: sesudah dibuka lagi harus terlihat.
  await pick();
  how = { status: 401, error: 'login_required' };
  await t.click('Simpan preset');
  await soon(() => sent, 2);
  await shut();
  go();
  is('an expired login offers to log in', await soon(() => onPage.getByRole('link', { name: 'Masuk di tab baru' }).isVisible()));
  await pick();
  is('reopening shows the message', await soon(() => t.page.locator('#preset-note-new').evaluate((e) => { const r = e.getBoundingClientRect(), box = e.closest('dialog').getBoundingClientRect(); return r.height > 0 && r.top >= box.top && r.bottom <= box.bottom; })));

  // Nama baru yang sedang diketik.
  how = null;
  await t.click(`Atur preset ${name}`);
  await t.click('Ganti nama');
  const field = t.page.locator(`#preset-name-${preset.id}`);
  await field.fill('Nama panjang');
  await shut();
  await pick();
  is('a new name being typed stays', await field.inputValue(), 'Nama panjang');
  await field.focus();
  await t.page.keyboard.press('Escape');
  is('Escape there cancels only that', [await field.count(), await dialog.count(), await soon(t.focus, `preset-manage-${preset.id}`)], [0, 1, `preset-manage-${preset.id}`]);
  await t.click('Ganti nama');
  await field.fill(`Kelas 7B ${stamp}`);
  await t.page.keyboard.press('Enter');
  await soon(() => sent, 3);
  await shut();
  go();
  is('a change that works is done after closing', await soon(line, `Preset: Kelas 7B ${stamp}`), `Preset: Kelas 7B ${stamp}`);
  is('without a word on the page', await onPage.innerText(), '');

  // Server merapikan spasi: preset yang baru disimpan tetap yang sedang dipakai, dan ketikannya tidak diubah.
  await t.field('time_limit').fill('65');
  await t.more();
  await t.field('discussion.prompt').fill('Ayo  bahas ');
  await t.saved();
  await pick();
  await t.page.locator('#preset-name').fill(`Spasi ${stamp}`);
  await t.click('Simpan preset');
  await soon(() => sent, 4);
  go();
  await t.see(`Preset “Spasi ${stamp}” sudah disimpan.`);
  is('active after saving with extra spaces', [await line(), await t.field('discussion.prompt').inputValue()], [`Preset: Spasi ${stamp}`, 'Ayo  bahas ']);
  await t.click(`Atur preset Spasi ${stamp}`);
  is('with nothing to replace', await t.button('Ganti isinya').count(), 0);

  // Jawaban yang datang terlambat tidak menghapus ketikan yang lebih baru dan tidak memindahkan fokus dari kolom lain.
  const other = (await presets()).find((p) => p.name === `Spasi ${stamp}`), rename = t.page.locator(`#preset-name-${other.id}`), next = t.page.locator('#preset-name');
  /** Fokus sesudah halaman sempat memindahkannya. */
  const settled = async () => { await sleep(200); return t.focus(); };
  await t.click('Ganti nama');
  await rename.fill(`Satu ${stamp}`);
  await t.page.keyboard.press('Enter');
  await soon(() => sent, 5);
  await rename.fill(`Dua ${stamp}`);
  go();
  await t.see(`Namanya sekarang “Satu ${stamp}”.`);
  is('a newer name typed while renaming stays', [await settled(), await rename.count() && await rename.inputValue()], [`preset-name-${other.id}`, `Dua ${stamp}`]);
  await rename.press('Enter');
  await soon(() => sent, 6);
  await next.fill('Sedang');
  go();
  await t.see(`Namanya sekarang “Dua ${stamp}”.`);
  is('a rename leaves the focus in another field', [await settled(), await rename.count()], ['preset-name', 0]);
  await t.click('Hapus');
  await confirm('Hapus');
  await soon(() => sent, 7);
  await next.fill('Sedang mengetik');
  go();
  await t.see(`Preset “Dua ${stamp}” sudah dihapus.`);
  is('so does a delete', await settled(), 'preset-name');
  await send('DELETE', `/api/presets/${preset.id}`);
  await t.click(`Atur preset Kelas 7B ${stamp}`);
  await t.page.locator(`#preset-new-${preset.id}`).click();
  await soon(() => sent, 8);
  await next.fill('Sedang mengetik lagi');
  go();
  await t.see('Preset ini tidak ada lagi.');
  is('and a preset that is gone', [await settled(), await next.inputValue()], ['preset-name', 'Sedang mengetik lagi']);
  await t.page.close();
  for (const p of await presets()) await send('DELETE', `/api/presets/${p.id}`);
});

if (empty) await run('Preset dan nomor ID', async () => {
  const words = { 'join.student_id_hint': '', 'join.student_id_label': 'NIM' }, id = await newQuiz('Nomor', { 'join.student_id': 'optional', ...words }), t = await screen(id);
  const line = () => t.page.locator('[data-preset] > p').innerText(), dialog = t.page.locator('dialog');
  const use = async (name) => { await t.click('Pilih preset'); await t.click(`Pakai preset ${name}`); await t.saved(); };
  await use('Ujian singkat');
  const after = await stored(id);
  is('a test asks for the number, in the words of the host', [await line(), after['join.student_id'], after['join.student_id_label'], after['join.student_id_hint']], ['Preset: Ujian singkat', 'required', 'NIM', '']);
  await t.click('Urungkan');
  await t.saved();
  is('undo brings the old choice back', await stored(id), { 'join.student_id': 'optional', ...words });
  await t.click('Pilih preset');
  await t.page.locator('#preset-name').fill(`Kampus ${stamp}`);
  await t.click('Simpan preset');
  await t.see(`Preset “Kampus ${stamp}” sudah disimpan.`);
  is('an own preset has all three', (await presets())[0].values, { 'join.student_id': 'optional', ...words });
  await t.click('Tutup');
  await use('Kelas');
  is('the defaults ask for no number, but keep the words', [await line(), await stored(id)], ['Preset: Kelas', words]);
  const plain = await newQuiz('Polos', {});
  await t.open(`/host?atur=${plain}`);
  await use(`Kampus ${stamp}`);
  is('and an own preset brings its words to another quiz', [await stored(plain), await dialog.count()], [{ 'join.student_id': 'optional', ...words }, 0]);
  await t.page.close();
  for (const p of await presets()) await send('DELETE', `/api/presets/${p.id}`);
});

if (empty) await run('Preset di HP', async () => {
  const long = 'W'.repeat(40);
  await send('POST', '/api/presets', { name: long, values: { time_limit: 45 }, for_new: true });
  const id = await newQuiz('Preset HP', { time_limit: 45 }), t = await screen(id, 'phone');
  const line = () => t.page.locator('[data-preset] > p').innerText(), sheet = t.page.locator('dialog');
  is('a long name fits', [await soon(line, `Preset: ${long}`), await t.page.evaluate(() => document.documentElement.scrollWidth)], [`Preset: ${long}`, 360]);
  await t.shot('hp-preset');
  await t.click('Pilih preset');
  await sheet.waitFor();
  await t.click(`Atur preset ${long}`);
  const fits = () => sheet.evaluate((e) => {
    const box = e.getBoundingClientRect(), small = [...e.querySelectorAll('button, a, input')].filter((one) => one.checkVisibility()).map((one) => one.closest('label') ?? one).filter((one) => one.getBoundingClientRect().height < 43.5);
    return [e.scrollWidth - e.clientWidth, box.left, box.width, Math.round(innerHeight - box.bottom), small.map((one) => one.outerHTML.slice(0, 90))];
  });
  is('a sheet at the bottom without sideways scroll, with targets of 44 px', await fits(), [0, 0, 360, 0, []]);
  await t.click('Ganti nama');
  is('also while renaming', await fits(), [0, 0, 360, 0, []]);
  await t.shot('hp-preset-lembar');
  await t.click('Batal');
  await t.click('Pakai preset Balapan');
  is('applied', await soon(line, 'Preset: Balapan'), 'Preset: Balapan');
  await t.saved();
  is('and stored', await stored(id), { 'confidence.enabled': false, 'discussion.enabled': false, 'speed_bonus.max': 500 });
  await t.click('Urungkan');
  await t.saved();
  is('and undone', await stored(id), { time_limit: 45 });
  await t.page.close();
});

if (empty) for (const p of await presets()) await send('DELETE', `/api/presets/${p.id}`);
for (const id of new Set(made)) await api.fetch(`${base}/api/quizzes/${id}`, { method: 'DELETE' });
await browser.close();
console.log(passed, 'ok');
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
