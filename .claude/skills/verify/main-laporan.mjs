#!/usr/bin/env node
// Memainkan satu kuis dengan nomor ID dan jawab ulang, lalu membandingkan laporannya (K-033) dan berkas CSV-nya dengan yang benar-benar dimainkan.
// Server harus sudah menyala dengan database (KUIS_DB_URL), karena tanpa database tidak ada laporan.
//   PW=<folder playwright-core> node main-laporan.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: nomor yang sama dua kali, nomor kosong, nama dan nomor yang berisi rumus, peserta terlambat dan yang tidak pernah menjawab, soal yang hasilnya tidak ditampilkan,
// kuis yang sedang berjalan tidak punya laporan, tautan di layar akhir, laporan terbuka tanpa nama, kunci yang tidak pernah ditampilkan ke kelas baru terlihat kalau diminta, laporan yang masih disimpan atau belum lengkap, "Coba lagi" di daftar, kuisnya dihapus, ukuran tombol, lebar layar, dan nomor ID tidak pernah dikirim ke layar kelas atau HP.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argumen, chrome } from './chrome.mjs';
if (!process.env.PW) { console.error('Isi PW dengan folder tempat playwright-core dipasang.'); process.exit(2); }
const { chromium } = createRequire(resolve(process.env.PW) + '/')('playwright-core');
const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : join(process.env.PW, 'out');
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? 'http://localhost:3109';
const browser = await chromium.launch({ executablePath: chrome(), args: argumen });
const problems = [], received = [];
let passed = 0;
const is = (name, got, want = true) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  good ? passed++ : problems.push(name);
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`);
};
const watch = (page, who) => {
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${who}: ${m.text()}`));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => { received.push(String(payload)); const m = JSON.parse(payload); if (m.type === 'state') page.last = m; }));
};
const laptop = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: 'id-ID', timezoneId: 'Asia/Jakarta', acceptDownloads: true });
const api = async (method, path, data) => { const r = await laptop.request.fetch(base + path, { method, data }); return [r.status(), await r.json()]; };
const [, first] = await api('GET', '/api/reports');
if (!first.database) { console.error('Server ini berjalan tanpa database. Isi KUIS_DB_URL.'); process.exit(2); }

const questions = [
  { type: 'multiple_choice', text: 'Berapa $\\frac{1}{2} + \\frac{1}{4}$?', options: ['$\\frac{2}{6}$', '$\\frac{3}{4}$', '$\\frac{1}{8}$', 'Tidak bisa dihitung karena penyebutnya berbeda'], correct: 2, explanation: '' },
  { type: 'multiple_choice', text: 'Apa hasil kode ini?\n```python\nprint(len("kuda") * 2)\n```', options: ['`8`', '`kudakuda`', '`42`'], correct: 1, explanation: '', settings: { 'reveal.correct_answer': 'never' } },
  { type: 'true_false', text: 'Matahari adalah sebuah planet.', options: ['Benar', 'Salah'], correct: 2, explanation: '' },
];
const title = `Laporan ${Date.now()}`;
const [, quiz] = await api('POST', '/api/quizzes', { title, settings: { 'join.student_id': 'optional', 'join.student_id_label': 'NIM', 'close_when_all_answered': false } });
const [, empty] = await api('GET', `/api/quizzes/${quiz.id}/questions`);
is('the questions are saved', (await api('PUT', `/api/quizzes/${quiz.id}/questions`, { revision: empty.revision, questions }))[0], 200);

const host = await laptop.newPage();
watch(host, 'host');
await host.goto(`${base}/host?kuis=${quiz.id}`);
await host.getByRole('button', { name: 'Buka ruang tunggu' }).click();
const code = (await host.locator('p.text-8xl').innerText()).replace(/\D/g, '');

/** Peserta tanpa layar: hanya koneksinya. */
const player = (name, student_id) => new Promise((ready, fail) => {
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/ws`), p = { name, id: student_id, close: () => ws.close() };
  p.answer = async (option, level) => { ws.send(JSON.stringify({ type: 'answer', phase_id: host.last.phase_id, option, level })); await until(() => p.last?.me.answer?.locked && p.last.phase_id === host.last.phase_id, `${name} answers`); };
  ws.onopen = () => ws.send(JSON.stringify({ type: 'join', code, name, student_id }));
  ws.onmessage = ({ data }) => { received.push(data); const m = JSON.parse(data); if (m.type === 'error') fail(new Error(`${name}: ${m.error}`)); if (m.type === 'state') { p.last = m; ready(p); } };
  ws.onerror = () => fail(new Error(`${name}: no connection`));
});
async function until(what, m, ms = 10_000) { for (const end = Date.now() + ms; !what(); await new Promise((r) => setTimeout(r, 25))) if (Date.now() > end) throw new Error(`timeout: ${m}`); }
const main = async (name) => { const before = host.last.phase_id; await host.getByRole('button', { name: new RegExp(`^${name}`) }).click(); await until(() => host.last.phase_id !== before && phone.last.phase_id === host.last.phase_id, name); };

// Satu peserta lewat halaman masuk yang sebenarnya, yang lain langsung.
const phone = await (await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, locale: 'id-ID' })).newPage();
watch(phone, 'phone');
await phone.goto(`${base}/?kode=${code}`);
await phone.getByLabel('Nama panggilan').fill('Rani');
await phone.getByRole('button', { name: 'Masuk', exact: true }).click();
await phone.locator('#student-id').fill('00123RAHASIA');
await phone.getByRole('button', { name: 'Masuk', exact: true }).click();
await phone.getByText('Halo, Rani').waitFor();
// Rumus yang terlambat menggeser jawaban, jadi ponsel mengabaikan ketukan sesaat sesudahnya. Seperti orang, ketuk lagi.
const press = async (n, done, m) => { for (let i = 0; i < 10; i++) { await phone.locator('main ul button').nth(n).click(); if (await done()) return; } throw new Error(`the phone ignores taps: ${m}`); };
const soon = (what) => until(what, '', 700).then(() => true, () => false);
const tap = async (option, level) => {
  await phone.waitForTimeout(150);
  await press(option, () => phone.getByText('Seberapa yakin?').waitFor({ timeout: 700 }).then(() => true, () => false), 'an option');
  await press(level, () => soon(() => phone.last.me.answer?.locked), 'a level');
};

const nasty = '=1+1;"a"', trap = '=HYPERLINK("http://rahasia.example";"x")';
const bima = await player('Bima', '00123RAHASIA'), long = await player('Sari', '12345678901234567890'), evil = await player(nasty, trap), silent = await player('Dimas', '');
await host.getByText('5 peserta').waitFor();
await main('Mulai');
const [running] = (await api('GET', '/api/reports'))[1].reports;
is('a running game is not in the list', running?.title === title, false);
await tap(2, 2);
await main('Tutup soal'); await main('Tampilkan hasil'); await main('Lanjut');
// Soal 1: dijawab ulang. Sari tidak menjawab ulang.
await tap(0, 2); await bima.answer(1, 0); await long.answer(1, 2); await evil.answer(3, 1);
await main('Tutup soal'); await main('Diskusikan'); await main('Jawab ulang');
await tap(1, 1); await bima.answer(1, 1); await evil.answer(0, 0);
await main('Tutup soal'); await main('Tampilkan hasil'); await main('Lanjut');
// Soal 2: Putri baru masuk.
const late = await player('Putri', '9');
await tap(0, 0); await bima.answer(1, 2); await evil.answer(0, 1); await late.answer(0, 2);
await main('Tutup soal'); await main('Tampilkan hasil'); await main('Lanjut');
// Soal 3: hasilnya tidak pernah ditampilkan.
await tap(1, 2); await main('Tutup soal');
await host.getByRole('button', { name: 'Akhiri kuis' }).click();
await host.getByRole('alertdialog').getByRole('button', { name: 'Akhiri kuis' }).click();
await host.getByText('Kuis selesai').waitFor();
const everyone = [['Rani', phone], ['Bima', bima], ['Sari', long], [nasty, evil], ['Dimas', silent], ['Putri', late]];
await until(() => everyone.every(([, p]) => p.last.phase === 'finished'), 'everyone sees the end');
const points = Object.fromEntries(everyone.map(([name, p]) => [name, p.last.me.total]));

/** Yang dimainkan di atas: nomor, jumlah benar (dari jawaban ulang), soal tanpa jawaban, dan tiap jawaban. Diurutkan menurut nomor, yang kosong terakhir. */
const B = 'Benar', S = 'Salah', T = 'Tidak menjawab';
const played = [
  [nasty, trap, 1, 0, [S, S, B]], ['Putri', '9', 1, 1, [T, T, B]], ['Bima', '00123RAHASIA', 1, 0, [B, B, S]], ['Rani', '00123RAHASIA', 2, 0, [S, B, B]],
  ['Sari', '12345678901234567890', 0, 1, [B, T, T]], ['Dimas', '', 0, 2, [T, T, T]],
];

// Layar akhir ada di proyektor. Laporannya terbuka di tab lain, tanpa nama atau nomor.
const link = host.getByRole('link', { name: 'Buka laporan di tab baru' });
const number = (await link.getAttribute('href')).match(/\d+$/)[0]; // jawaban bisa masih disimpan, atau akhir kuisnya belum
for (const end = Date.now() + 10_000; (await api('GET', `/api/reports/${number}`))[0] !== 200; await host.waitForTimeout(50)) if (Date.now() > end) throw new Error('timeout: the report is saved');
await host.screenshot({ path: join(out, 'laporan-layar-akhir.png') });
const opened = laptop.waitForEvent('page');
await link.click();
const page = await opened;
watch(page, 'report');
await page.getByRole('heading', { name: title }).waitFor();
is('the final screen stays', await host.getByText('Kuis selesai').isVisible());
const text = () => page.locator('main').innerText();
const shown = await text();
is('the report opens without a name or a number', ['Rani', 'Bima', 'RAHASIA', '1234567'].filter((w) => shown.includes(w)), []);
is('and says that the other part has them', await page.getByText('berisi data pribadi: nama, NIM, dan hasil tiap orang').isVisible());
is('it says what is left out', [await page.getByText('2 dari 3 soal dihitung.').isVisible(), await page.getByText('Soal pemanasan juga tidak masuk.').isVisible(), (await text()).includes('Matahari')], [true, true, false]);
is('and what differs from the defaults', await page.getByText('Minta nomor ID (Boleh dikosongkan)').isVisible());

/** Baris satu soal: angka tiap putaran. */
const bars = (n) => page.locator('main ol > li').nth(n).evaluate((li) => [...li.querySelectorAll('ul > li')].map((row) => [...row.querySelectorAll('.tabular-nums')].filter((e) => e.querySelector('.sr-only')).map((e) => parseInt(e.textContent, 10))));
is('question 1, both rounds, with who did not answer', await bars(0), [[1, 1], [2, 2], [0, 0], [1, 0], [2, 3]]);
is('question 2, with one round', await bars(1), [[3], [1], [0], [2]]);
const summary = (n) => page.locator('main ol > li').nth(n).locator('div').first().innerText().then((s) => s.replace(/\s+/g, ' '));
const answers = () => page.locator('main ol ul > li', { hasText: 'Jawaban benar' }).evaluateAll((all) => all.map((e) => e.textContent.trim()[0]));
const green = () => page.locator('main ol ul .bg-good').count();
const soal1 = 'Soal 1 Pertama: 50% benar dari 4 jawaban Jawab ulang: 67% benar dari 3 jawaban';
// Soal 2 diatur supaya jawabannya tidak pernah tampil di kelas, dan laporan ini terbuka di proyektor.
const secret = async (name) => is(name, [await summary(0), await summary(1), await answers(), await green()], [soal1, 'Soal 2 4 jawaban', ['B'], 1]);
await secret('the answer that the class never saw is hidden, with the percentage and the color');
is('math and code are drawn', [await page.locator('.katex').count() > 3, await page.locator('code').count() >= 4], [true, true]);

const sizes = async (name) => {
  for (const dark of [false, true]) for (const width of [360, 390, 1280]) {
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
    await page.setViewportSize({ width, height: width < 600 ? 780 : 860 });
    await page.waitForTimeout(250);
    is(`${name}, ${width} px, ${dark ? 'dark' : 'light'}: no sideways scroll, targets of 44 px`, await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, [...document.querySelectorAll('button, a, label')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.outerHTML.slice(0, 80))]), [0, []]);
    await page.screenshot({ path: join(out, `${name}-${width}${dark ? '-gelap' : ''}.png`), fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
};
await sizes('laporan-soal');
await page.getByRole('button', { name: 'Tampilkan jawaban benar' }).click();
is('the teacher can ask for it', [await summary(0), await summary(1), await answers(), await green()], [soal1, 'Soal 2 75% benar dari 4 jawaban', ['B', 'A'], 2]);
await sizes('laporan-kunci');
await page.getByRole('button', { name: 'Sembunyikan jawaban benar' }).click();
await secret('and hide it again');
await page.getByRole('button', { name: 'Tampilkan jawaban benar' }).click();

await page.getByRole('radio', { name: 'Per soal' }).focus();
await page.keyboard.press('ArrowRight');
is('the arrow keys change the view', await page.getByRole('radio', { name: 'Per peserta' }).isChecked());
const table = () => page.getByRole('table').evaluate((t) => [...t.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.innerText.trim())));
const score = (n) => new Intl.NumberFormat('id-ID').format(n).replace('-', '−');
is('the table of players', await table(), [['Nama', 'NIM', 'Jumlah benar', 'Poin permainan'],
  ...played.map(([name, nim, right, blank]) => [name, nim || 'Tidak diisi', `${right} dari 2${blank ? `\n${blank} tidak dijawab` : ''}`, score(points[name])])]);
// Rani (−800 + 700) / 2 + 400, Bima (400 + 700) / 2 − 800, Sari 1000 / 2, rumus (−200 + 0) / 2 + 700.
is('points of the game, by hand', points, { Rani: 350, Bima: -250, Sari: 500, [nasty]: 600, Dimas: 0, Putri: 1000 });
await sizes('laporan-peserta');

const waiting = page.waitForEvent('download');
await page.getByRole('button', { name: 'Unduh CSV' }).click();
const file = await waiting, path = join(out, 'laporan.csv');
await file.saveAs(path);
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jakarta' }).format(new Date());
is('the name of the file', file.suggestedFilename(), `Laporan ${title} ${day}.csv`);
const safe = (v) => (/^(?!(Benar|Salah)$)\p{L}\P{Nd}*$/u.test(v) || !v ? `"${v}"` : `"=""${v.replaceAll('"', '""""')}"""`);
is('the file has what was played', readFileSync(path, 'utf8').split('\r\n'), [
  '\ufeff"Nama";"NIM";"Jumlah benar";"Jumlah soal";"Tidak menjawab";"Poin permainan";"Soal 1 (pertama)";"Soal 1 (jawab ulang)";"Soal 2"',
  ...played.map(([name, nim, right, blank, marks]) => [safe(name), safe(nim), right, 2, blank, points[name], ...marks.map(safe)].join(';')), '',
]);

await page.reload();
await page.getByRole('heading', { name: title }).waitFor();
is('a reload opens without names again', (await text()).includes('Rani'), false);
await secret('and without the answer');

/** Menjawab satu permintaan sendiri, seperti server yang masih menyimpan atau sedang bermasalah. */
const instead = async (path, status, json) => { await page.unroute(path).catch(() => {}); await page.route(path, (r) => r.fulfill({ status, json })); };
const quietly = async (what) => { const before = problems.length; await what(); await page.waitForTimeout(100); problems.splice(before, problems.length, ...problems.slice(before).filter((p) => !/status of (409|503)/.test(p))); };
const own = `**/api/reports/${number}`, full = (await api('GET', `/api/reports/${number}`))[1];
await quietly(async () => {
  await instead(own, 409, { error: 'report_saving' });
  await page.reload();
  is('a game that is still being saved says so', (await page.getByRole('alert').innerText()).includes('jawabannya masih disimpan'));
  await sizes('laporan-disimpan');
  await instead(own, 200, { ...full, incomplete: true });
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await page.getByRole('heading', { name: title }).waitFor();
  is('and an incomplete report too', await page.getByText('Laporan ini mungkin belum lengkap').isVisible());
  await sizes('laporan-belum-lengkap');
  await page.unroute(own);
});
await page.reload();
await page.getByRole('heading', { name: title }).waitFor();
is('a complete one does not', (await text()).includes('belum lengkap'), false);

// "Coba lagi" mengulang permintaan yang gagal: memuat daftarnya lagi, atau mengambil halaman berikutnya.
await quietly(async () => {
  const every = /\/api\/reports(\?.*)?$/, asked = [], game = (id) => ({ id, title: `Kuis ${id}`, opened_at: '2026-12-27T03:00:00Z', players: 1 });
  let down = false, games = [];
  await page.route(every, (r) => {
    const { search } = new URL(r.request().url());
    asked.push(search);
    if (down) return r.fulfill({ status: 503, json: { error: 'failed' } });
    return r.fulfill({ json: { database: true, reports: search ? [game(1)] : games, more: !search && games.length > 0 } });
  });
  const again = () => page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }); // tombol kembali
  const retry = async () => { await page.getByRole('alert').waitFor(); down = false; asked.length = 0; await page.getByRole('button', { name: 'Coba lagi' }).click(); await page.waitForTimeout(300); };
  const names = () => page.locator('main li a').allInnerTexts();
  await page.goto(`${base}/host?laporan`);
  await page.getByText('Belum ada kuis yang selesai').waitFor();
  games = [game(3), game(2)]; down = true; await again(); await retry();
  is('a failed refresh of an empty list is tried again', [asked, await names()], [[''], ['Kuis 3', 'Kuis 2']]);
  games = [game(4), game(3), game(2)]; down = true; await again(); await retry();
  is('a failed refresh of a list is tried again', [asked, await names()], [[''], ['Kuis 4', 'Kuis 3', 'Kuis 2']]);
  down = true; await page.getByRole('button', { name: 'Tampilkan yang lebih lama' }).click(); await retry();
  is('a failed next page is tried again', [asked, await names()], [['?before=2'], ['Kuis 4', 'Kuis 3', 'Kuis 2', 'Kuis 1']]);
  await page.unroute(every);
});

// Daftarnya, dari "Kuis saya", juga sesudah kuisnya dihapus.
is('the quiz is deleted', (await api('DELETE', `/api/quizzes/${quiz.id}`))[0], 200);
await page.goto(`${base}/host?daftar`);
await page.getByRole('link', { name: 'Laporan', exact: true }).click();
const entry = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: title, exact: true }) });
await entry.waitFor();
is('the newest game is first, with its players', [await page.getByRole('listitem').first().innerText().then((s) => s.startsWith(title)), (await entry.innerText()).endsWith('6\u00a0peserta')], [true, true]);
await sizes('laporan-daftar');
await entry.getByRole('link').click();
await page.getByRole('heading', { name: title }).waitFor();
is('its report is still there', await page.getByText('Soal 1', { exact: true }).isVisible());
const errors = problems.length;
await page.goto(`${base}/host?laporan=999999999`);
await page.getByRole('alert').waitFor();
is('an unknown report says so', (await page.getByRole('alert').innerText()).startsWith('Laporan ini tidak ada.'));
problems.splice(errors, problems.length, ...problems.slice(errors).filter((p) => !/404/.test(p)));

is('no screen of the game ever received a number', [received.length > 60, received.filter((m) => /RAHASIA|rahasia|1234567890/.test(m)).length], [true, 0]);
for (const p of [bima, long, evil, silent, late]) p.close();
await browser.close();
console.log(passed, 'ok');
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
