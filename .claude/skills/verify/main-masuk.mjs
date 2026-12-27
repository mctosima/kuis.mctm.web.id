#!/usr/bin/env node
// Mencoba laptop yang dipakai bergantian oleh dua pengajar, dengan login menyala. Skrip ini menyalakan servernya sendiri (perlu Go) dari tes
// TestServeLoginForBrowsers, yang juga menjadi pengganti Google. Halamannya harus sudah dibuat: npm run build di web/.
//   PW=<folder playwright-core> node main-masuk.mjs [--out DIR]   (PORT=3119 untuk port lain)
// Yang diperiksa: keluar di satu jendela menutup kuis di jendela lain, juga layar akhirnya; muat ulang, tombol kembali, dan /host?lanjut tidak membukanya
// lagi; pengajar berikutnya tidak ditawari dan ditolak; pengajar pertama bisa melanjutkan sesudah masuk lagi, juga bila pengajar berikutnya membuka ruang
// sendiri; layar akhir yang sudah ditutup server dan jendela yang masuknya sudah kedaluwarsa juga tertutup;
// masuk yang ditolak dan keluar tanpa internet tidak mengganggu kuis; layar akhir kembali sesudah masuk lagi;
// editor soal, tempel dari AI, pengaturan, laporan, halaman mulai, dan "Kuis saya" juga tersembunyi, dan kembali utuh hanya untuk pengajar yang sama;
// preset hilang dari halaman begitu pengajarnya keluar, juga namanya di pemberitahuan "Urungkan"; dan bila browser tidak memberi tahu halamannya,
// server sendiri yang menjaga preset pengajar lain, dan gambar soal tidak ikut ke akun berikutnya;
// gambar yang sedang diunggah atau gagal saat pengajarnya keluar tidak hilang, tidak terlihat, dan tidak masuk ke akun berikutnya.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { argumen, chrome } from './chrome.mjs';
if (!process.env.PW) { console.error('Isi PW dengan folder tempat playwright-core dipasang.'); process.exit(2); }
const { chromium } = createRequire(resolve(process.env.PW) + '/')('playwright-core');
const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : join(process.env.PW, 'out');
mkdirSync(out, { recursive: true });
const port = process.env.PORT ?? '3118', base = `http://localhost:${port}`;
const problems = [], ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) problems.push(m); };

const server = spawn('go', ['test', '-count=1', '-timeout=10m', '-run=^TestServeLoginForBrowsers$', '.'], {
  cwd: join(dirname(fileURLToPath(import.meta.url)), '../../../server'), env: { ...process.env, KUIS_LOGIN_TEST_PORT: port },
  detached: true, stdio: ['ignore', 'pipe', 'inherit'], // sekelompok, supaya program yang dibuat "go test" ikut dimatikan
});
let log = '';
server.stdout.on('data', (d) => { log += d; });
const stop = () => { try { process.kill(-server.pid); } catch { /* sudah berhenti */ } };
process.on('exit', stop);
for (const end = Date.now() + 120_000; !(await fetch(`${base}/version`).then((r) => r.ok, () => false)); await new Promise((r) => setTimeout(r, 200))) {
  if (server.exitCode !== null || Date.now() > end) { console.error('Server tidak menyala.', log); process.exit(1); }
}

const browser = await chromium.launch({ executablePath: chrome(), args: argumen });
let email = '';
async function device(options) {
  const context = await browser.newContext({ locale: 'id-ID', deviceScaleFactor: 2, ...options });
  // Google: langsung kembali ke /masuk sebagai akun yang dipilih di "email".
  await context.route('https://accounts.google.com/**', async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const token = await fetch(`${base}/test/google?${new URLSearchParams({ email, nonce: q.get('nonce') })}`).then((r) => r.text());
    await route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}#${new URLSearchParams({ id_token: token, state: q.get('state') })}` } });
  });
  await context.addInitScript(() => { window.sockets = []; window.WebSocket = class extends WebSocket { constructor(...a) { super(...a); sockets.push(this); } }; });
  return context;
}
const laptop = await device({ viewport: { width: 1280, height: 800 } });
const open = async (context, path) => {
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${m.text()} (${m.location().url})`));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => { const m = JSON.parse(payload); if (m.type === 'error') page.refused = m.error; if (m.type === 'state') page.states = (page.states ?? 0) + 1; }));
  await page.goto(base + path);
  return page;
};
const seen = (l) => l.waitFor({ timeout: 10_000 }).then(() => true, () => false);
const canSee = (l) => l.evaluateAll((all) => all.some((e) => e.checkVisibility({ visibilityProperty: true })));
const visible = (l) => l.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true, () => false);
const button = (p, name) => p.getByRole('button', { name, exact: true });
const enter = (p) => button(p, 'Masuk dengan Google');
const list = (p) => p.getByRole('heading', { name: 'Kuis saya' });
const resume = (p) => p.getByRole('link', { name: 'Lanjutkan kuis yang berjalan' });
const game = (p) => p.locator('[data-game]');
const logIn = async (p, who) => { email = who; await enter(p).click(); await list(p).waitFor(); };
const logOut = async (p) => { await p.goto(`${base}/host?daftar`); await button(p, 'Keluar').click(); await enter(p).waitFor(); };
/** Halaman dibuka lagi: harus ditolak server dengan alasan ini, tanpa satu pun keadaan kuis terkirim. */
const refused = async (p, go, why, shows, m) => {
  p.refused = null; p.states = 0;
  await go();
  ok((await seen(shows(p))) && (await game(p).count()) === 0 && p.refused === why && p.states === 0, `${m} (${p.refused}, ${p.states} states)`);
};
const shot = (p, name) => p.screenshot({ path: join(out, `${name}.png`) });

const A = 'ani@example.com', B = 'budi@example.com', GUEST = 'tamu@example.com';
const openRoom = async (p) => {
  await p.goto(`${base}/host?kuis=0`);
  await button(p, 'Buka ruang tunggu').click();
  await button(p, 'Tutup ruang').waitFor();
  return p.evaluate(() => history.state.code);
};
const one = await open(laptop, '/host');
await logIn(one, A);
const first = await openRoom(one);
const two = await open(laptop, '/host');
ok(await seen(resume(two)), 'the teacher is offered the running game in a second window');

await logOut(two);
ok((await seen(enter(one))) && (await game(one).count()) === 0, 'logging out in one window closes the game in the other');
await shot(one, 'laptop-sesudah-keluar');
await refused(one, () => one.reload(), 'login_required', enter, 'a reload does not open it');
await one.goto(`${base}/privasi`);
await refused(one, () => one.goBack(), 'login_required', enter, 'nor does the back button');
await refused(two, () => two.goto(`${base}/host?lanjut`), 'login_required', enter, 'nor does the address of "Lanjutkan"');

await logIn(two, B);
await two.waitForLoadState('networkidle');
ok((await resume(two).count()) === 0, 'the next teacher is not offered the game');
await shot(two, 'laptop-pengajar-berikutnya');
await two.goto(`${base}/host?kuis=0`);
await button(two, 'Buka ruang tunggu').waitFor();
ok((await resume(two).count()) === 0, 'also not on the start page of a quiz');
await refused(two, () => two.goto(`${base}/host?lanjut`), 'not_yours', list, 'and is refused with the address of "Lanjutkan"');
await refused(one, () => one.reload(), 'not_yours', (p) => button(p, 'Buka ruang tunggu'), 'and in the window that had the game');
await openRoom(one);
await one.goto(`${base}/host?daftar`);
ok(await seen(resume(one)), 'the next teacher opens a room, leaves it, and is offered it');

await logOut(two);
await logIn(two, A);
ok(await seen(resume(two)), 'the first teacher is offered the game again after logging in');
await shot(two, 'laptop-pengajar-pertama-kembali');
await resume(two).click();
ok((await seen(button(two, 'Tutup ruang'))) && (await two.evaluate(() => history.state.code)) === first, 'and continues it, not the room of the next teacher');

// Dua kuis dari pengajar yang sama: yang lebih lama tetap ditawarkan, walaupun jendelanya sudah ditutup (K-082).
await two.goto(`${base}/host?daftar`);
await openRoom(one);
await button(one, 'Tutup ruang').click();
await one.getByRole('alertdialog').getByRole('button', { name: 'Tutup ruang' }).click();
await button(one, 'Buka ruang tunggu').waitFor();
ok(await seen(resume(one)), 'an older game without a window is offered when the newer one is over');
await resume(one).click();
await button(one, 'Tutup ruang').waitFor();
ok((await one.evaluate(() => history.state.code)) === first, 'and it is the older one');
await one.goto(`${base}/host?daftar`);
await resume(two).click();
await button(two, 'Tutup ruang').waitFor();

// Layar akhir: juga hilang sesudah keluar. Perlu satu pemain, karena ruang tunggu yang ditutup tidak punya layar akhir.
const final = (p) => button(p, 'Kembali ke Kuis saya');
const mobile = { viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true };
/** Satu pemain masuk ke ruang di jendela ini, lalu kuisnya diakhiri. */
const playToEnd = async (p, phone) => {
  const player = await open(phone, '/');
  await player.getByLabel('Kode').fill(await p.evaluate(() => history.state.code));
  await player.getByLabel('Nama panggilan').fill('Citra');
  await player.getByRole('button', { name: 'Masuk', exact: true }).click();
  await player.getByText('Kamu sudah masuk.').first().waitFor();
  await p.getByRole('button', { name: /^Mulai/ }).click();
  await p.getByRole('button', { name: /^Tutup soal/ }).waitFor();
  await button(p, 'Akhiri kuis').click();
  await p.getByRole('alertdialog').or(p.getByRole('dialog')).getByRole('button', { name: 'Akhiri kuis' }).click();
  await final(p).waitFor();
  return player;
};
const phone = await device(mobile), player = await playToEnd(two, phone);
await two.reload();
ok(await seen(final(two)), 'the final screen loads again for its teacher');
await one.goto(`${base}/host`);
await logOut(one);
ok((await seen(enter(two))) && (await game(two).count()) === 0, 'logging out closes the final screen in the other window');
await refused(two, () => two.reload(), 'login_required', enter, 'and a reload does not open it');
await logIn(one, B);
await refused(two, () => two.reload(), 'not_yours', list, 'nor for the next teacher');
ok((await player.locator('main').isVisible()) && !(await player.getByText('Koneksi terputus').isVisible()), 'the player stays connected');

// Layar akhir yang sudah ditutup server tidak punya koneksi lagi, tetapi juga harus hilang sesudah keluar.
await logOut(one);
await logIn(one, A);
await openRoom(two);
await playToEnd(two, await device(mobile));
const closed = two.evaluate(() => new Promise((r) => sockets.at(-1).addEventListener('close', (e) => r(e.reason))));
await fetch(`${base}/test/tick`);
ok((await closed) === 'ended' && (await final(two).isVisible()), 'a final screen stays when the server has closed the game');
await one.goto(`${base}/host?daftar`);
await button(one, 'Keluar').waitFor();
const before = problems.length;
await laptop.route('**/api/logout', async (route) => { await route.fetch(); await route.abort(); });
await button(one, 'Keluar').click();
ok((await seen(enter(two))) && (await game(two).count()) === 0, 'and closes after logging out, also when the answer to that is lost');
ok((await seen(enter(one))) && (await list(one).count()) === 0, 'and the window where "Keluar" was pressed ends at the login page too');
await laptop.unroute('**/api/logout');
for (let i = problems.length; i-- > before;) if (problems[i].includes('ERR_FAILED')) problems.splice(i, 1); // the lost answer itself

// Masuk yang sudah kedaluwarsa: jendela yang terhubung berjalan terus, sampai ada yang masuk di laptop yang sama.
await logIn(one, A);
await openRoom(two);
await laptop.clearCookies();
await one.goto(`${base}/host?daftar`);
await enter(one).waitFor();
ok(await button(two, 'Tutup ruang').isVisible(), 'an expired login does not close a connected game');
two.refused = null;
await logIn(one, B);
ok((await seen(button(two, 'Buka ruang tunggu'))) && (await game(two).count()) === 0 && two.refused === 'not_yours', 'but the login of the next teacher does');

// Masuk yang gagal bukan pergantian pengajar: jendela kuis tidak dimuat ulang (jawaban palsu dari Google ditolak server).
await openRoom(two);
await laptop.clearCookies();
await one.goto(`${base}/host?daftar`);
await enter(one).waitFor();
const same = (p) => p.evaluate(() => { window.same = true; });
const stays = async (p) => { await p.waitForTimeout(1500); return (await p.evaluate(() => window.same === true).catch(() => false)) && (await game(p).isVisible()); };
/** Menjalankan sesuatu yang memang menimbulkan galat jaringan, lalu membuang galat itu dari daftar masalah. */
const expecting = async (text, go) => { const from = problems.length; await go(); for (let i = problems.length; i-- > from;) if (problems[i].includes(text)) problems.splice(i, 1); };
await same(two);
await expecting('400 (Bad Request)', async () => {
  await one.goto(`${base}/masuk#id_token=palsu&state=palsu`);
  await one.getByRole('alert').waitFor();
  ok(await stays(two), 'a refused login leaves the game in the other window alone');
});

// "Keluar" tanpa internet: jendela kuis menunggu sampai server terjangkau, bukan menjadi halaman galat browser.
await logIn(one, B);
await button(two, 'Tutup ruang').waitFor();
await one.goto(`${base}/host?daftar`);
await button(one, 'Keluar').waitFor();
await same(two);
await expecting('ERR_INTERNET_DISCONNECTED', async () => {
  await laptop.setOffline(true);
  await button(one, 'Keluar').click();
  await one.getByRole('alert').waitFor();
  ok(await stays(two), 'logging out without internet leaves the game on the screen');
  ok((await visible(button(one, 'Coba lagi'))) && !(await canSee(list(one))), 'but hides the quizzes where "Keluar" was pressed');
  await laptop.setOffline(false);
  ok((await visible(list(one))) && (await canSee(one.getByRole('alert'))) && (await button(one, 'Keluar').getAttribute('aria-disabled')) === 'false', 'which come back with the internet, and say that it did not work');
  await two.waitForFunction(() => window.same !== true, null, { timeout: 15_000 }).catch(() => {});
  ok(await seen(button(two, 'Tutup ruang')), 'and the game is there when the internet is back');
});

// Masuk kedaluwarsa di layar akhir, lalu koneksinya putus sebentar: sesudah masuk lagi, hasilnya kembali. Pengajar lain tidak mendapatkannya.
const expireAtEnd = async () => {
  await laptop.clearCookies();
  await two.evaluate(() => sockets.at(-1).close());
  await enter(two).waitFor();
};
for (const [who, m] of [[B, 'the final screen comes back after logging in again'], [A, 'but not for another teacher']]) {
  await two.goto(`${base}/host`);
  if (await enter(two).isVisible().catch(() => false)) await logIn(two, B);
  await openRoom(two);
  await playToEnd(two, await device(mobile));
  await expireAtEnd();
  email = who; two.refused = null; two.states = 0;
  await enter(two).click();
  if (who === B) {
    ok(await seen(final(two)), m);
    await two.reload();
    ok(await seen(final(two)), 'and stays after a reload');
  }
  if (who === A) ok((await seen(list(two))) && (await two.waitForTimeout(500), await game(two).count()) === 0 && two.states === 0 && two.refused === 'not_yours', `${m} (${two.refused})`);
}
await logOut(two);
email = B;
await enter(two).click();
ok(await seen(final(two)), 'and its own teacher still gets it back after that');

// Sama, tetapi masuk lagi di jendela lain: halaman masuk di jendela ini berganti sendiri menjadi layar akhirnya.
const expireBoth = async () => { await expireAtEnd(); await one.goto(`${base}/host?daftar`); await enter(one).waitFor(); };
await openRoom(two);
await playToEnd(two, await device(mobile));
await expireBoth();
await logIn(one, B);
ok(await seen(final(two)), 'the final screen also comes back after logging in again in another window');
await expireBoth();
await two.goto(`${base}/host?daftar`);
await enter(two).waitFor();
await logIn(one, B);
ok((await seen(list(two))) && (await two.waitForTimeout(500), await game(two).count()) === 0, 'but not over the list that the teacher opened');
// Sesudah ruang baru dibuka di jendela ini, layar akhir yang lama tidak lagi menggantikan daftarnya.
await openRoom(two);
await logOut(two);
email = B;
await enter(two).click();
ok((await seen(resume(two))) && (await two.waitForTimeout(500), await final(two).count()) === 0, 'nor over the list that offers a newer game');
await openRoom(two);
await playToEnd(two, await device(mobile));
await expireBoth();
two.refused = null; two.states = 0;
await two.evaluate(() => new MutationObserver(() => document.querySelector('[data-game]') && sessionStorage.setItem('flash', 'yes')).observe(document.body, { childList: true, subtree: true }));
await logIn(one, A);
await two.waitForFunction(() => performance.getEntriesByType('navigation')[0].type === 'reload');
ok((await seen(button(two, 'Buka ruang tunggu'))) && (await two.evaluate(() => sessionStorage.getItem('flash') === null)) && (await two.waitForTimeout(500), await game(two).count()) === 0 && two.states === 0 && two.refused === 'not_yours', `nor for another teacher (${two.refused})`);
await same(two);
await logOut(one);
ok(await two.evaluate(() => window.same === true), 'whose window does not keep loading again');
await logIn(one, B);
ok(await seen(final(two)), 'and its own teacher gets it back when they log in there next');
await two.goto(`${base}/host?daftar`);
ok((await seen(list(two))) && (await two.waitForTimeout(500), await game(two).count()) === 0, 'and a list opened after that stays a list');
await logOut(two);
await logIn(two, B);
ok((await two.waitForTimeout(500), await game(two).count()) === 0, 'also after logging in again');

// Jendela yang tertidur baru membaca penolakannya sesudah pengajarnya masuk lagi di jendela lain.
await two.addInitScript(() => window.addEventListener('storage', (e) => window.sleeping && e.stopImmediatePropagation()));
await openRoom(two);
await playToEnd(two, await device(mobile));
await laptop.clearCookies();
await two.evaluate(() => {
  const late = [], hold = (f) => (e) => (window.sleeping ? late.push(() => f(e)) : f(e));
  window.sleeping = true;
  window.WebSocket = class extends WebSocket {
    set onmessage(f) { super.onmessage = hold(f); }
    set onclose(f) { super.onclose = hold(f); }
  };
  window.late = late;
  sockets.at(-1).close();
});
await two.waitForFunction(() => window.late.length > 0);
await one.goto(`${base}/host?daftar`);
await logIn(one, B);
await two.evaluate(() => { window.sleeping = false; for (const go of window.late) go(); });
ok(await seen(final(two)) && (await two.waitForTimeout(500), await two.evaluate(() => performance.getEntriesByType('navigation')[0].type === 'reload' && window.late === undefined)), 'a window that slept through the login gets its final screen back too');
await two.goto(`${base}/host?daftar`); // alamat yang sama akan dianggap muat ulang

// Pengajar yang sama masuk lagi: kuisnya menyambung sendiri.
await openRoom(two);
await laptop.clearCookies();
await one.goto(`${base}/host?daftar`);
two.states = 0;
await logIn(one, B);
await two.waitForFunction(() => performance.getEntriesByType('navigation')[0].type === 'reload');
ok((await seen(button(two, 'Tutup ruang'))) && two.states > 0, 'when the same teacher logs in again, the game comes back by itself');

// Browser lama tanpa AbortSignal.any (misalnya Safari sebelum 17.4): jendela kuis tetap harus tertutup.
const older = await device({ viewport: { width: 1280, height: 800 } });
await older.addInitScript(() => { delete AbortSignal.any; });
const left = await open(older, '/host'), next = await open(older, '/host');
await logIn(left, A);
await openRoom(left);
await older.clearCookies();
await next.goto(`${base}/host?daftar`);
await logIn(next, B);
ok((await next.evaluate(() => AbortSignal.any === undefined)) && (await seen(button(left, 'Buka ruang tunggu'))) && (await game(left).count()) === 0, 'an older browser also closes the game when the next teacher logs in');
await older.close();

// Jendela tanpa kuis yang berjalan (K-091): soal, pengaturan, dan daftar kuis juga tersembunyi sesudah "Keluar" di jendela lain, tanpa kehilangan tulisan.
const awayTitle = (p) => p.getByText('Masuk lagi untuk membuka halaman ini', { exact: true });
const goOn = (p) => button(p, 'Sudah masuk, lanjutkan');
const aReport = {
  id: 7, title: 'Laporan rahasia', opened_at: '2026-12-27T03:00:00Z', changed: [], id_label: 'NIM', grade_round: 'last', warmup: false, total: 1, letters: true, incomplete: false,
  questions: [{ number: 1, text: 'Soal rahasia?', options: ['Ya', 'Tidak'], correct: 0, multiplier: 1, secret: false, rounds: [{ counts: [1, 0], answered: 1, percent: 100 }] }],
  players: [{ name: 'Peserta rahasia', student_id: 'NIM-RAHASIA-007', correct: 1, blank: 0, points: 1000, marks: ['+'] }],
};
const send = (p, method, path, body) => p.evaluate(async ([method, path, body]) => (await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json(), [method, path, body]);
for (const [name, options] of [['laptop', { viewport: { width: 1280, height: 800 } }], ['hp', mobile]]) {
  const shared = await device(options);
  // Jendela yang tertidur tidak menerima kabar dari jendela lain. Dipasang sebelum halamannya, supaya mendahului halamannya.
  await shared.addInitScript(() => window.addEventListener('storage', (e) => window.sleeping && e.stopImmediatePropagation()));
  const door = await open(shared, '/host');
  await logIn(door, A);
  const { id } = await send(door, 'POST', '/api/quizzes', { title: 'Kuis rahasia' });
  const { revision } = await send(door, 'GET', `/api/quizzes/${id}/questions`);
  await send(door, 'PUT', `/api/quizzes/${id}/questions`, { revision, questions: [{ type: 'multiple_choice', text: 'Soal rahasia?', options: ['Benar sekali', 'Salah sekali'], correct: 1 }] });
  const stored = async () => (await send(door, 'GET', `/api/quizzes/${id}/questions`)).questions?.[0].text;

  const text = (p) => p.locator('#q-text');
  const editor = await open(shared, `/host?edit=${id}`);
  if (name === 'hp') await editor.locator('[id^=row-]').first().click();
  await text(editor).waitFor();
  const paste = await open(shared, `/host?edit=${id}`);
  await button(paste, 'Tempel dari AI').first().click();
  await paste.locator('#paste-answer').fill('jawaban AI rahasia');
  const settings = await open(shared, `/host?atur=${id}`);
  await settings.locator('#more').click();
  await settings.locator('#search').fill('waktu');
  const start = await open(shared, `/host?kuis=${id}`);
  await button(start, 'Buka ruang tunggu').waitFor();
  const quizzes = await open(shared, '/host?daftar');
  await quizzes.getByText('Kuis rahasia').first().waitFor();
  await button(quizzes, 'Buat kuis').click();
  await quizzes.locator('#quiz-title').fill('Judul yang belum disimpan');
  // Laporan butuh database, yang tidak ada di server uji ini, jadi jawabannya dibuat di sini: hanya pemilik kuisnya yang mendapatkannya.
  await shared.route('**/api/reports/7', (route) => (email === A ? route.fulfill({ json: aReport }) : route.fulfill({ status: 404, json: { error: 'report_not_found' } })));
  const report = await open(shared, '/host?laporan=7');
  await report.getByText('Per peserta', { exact: true }).click();
  await report.getByText('Peserta rahasia').waitFor();
  const asleep = await open(shared, `/host?atur=${id}`);
  await asleep.locator('#title').waitFor();
  await asleep.evaluate(() => { window.sleeping = true; });
  const windows = { editor: [editor, text(editor)], paste: [paste, paste.locator('#paste-answer')], settings: [settings, settings.locator('#search')], start: [start, button(start, 'Buka ruang tunggu')], 'Kuis saya': [quizzes, quizzes.locator('#quiz-title')], report: [report, report.getByText('Peserta rahasia')] };
  for (const [p] of Object.values(windows)) await p.evaluate(() => { window.same = true; });

  await expecting('401 (Unauthorized)', async () => {
    // Tersimpan tidak bisa lagi: tulisan ini hanya ada di layar.
    await editor.route(`**/api/quizzes/${id}/questions`, (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()));
    await expecting('ERR_FAILED', async () => {
      await text(editor).fill('Soal rahasia yang belum tersimpan?');
      await editor.waitForTimeout(3000);
    });
    await editor.unroute(`**/api/quizzes/${id}/questions`);
    await logOut(door);
    for (const [where, [p, secret]] of Object.entries(windows)) {
      ok((await visible(awayTitle(p))) && !(await canSee(secret)) && !(await canSee(p.getByText(/rahasia/i))), `${name}: logging out in another window hides ${where}`);
    }
    await shot(editor, `${name}-editor-sesudah-keluar`);
    ok((await editor.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) && (await canSee(goOn(editor))), `${name}: and the page in front of it fits`);
    await goOn(editor).click();
    ok((await visible(awayTitle(editor))) && !(await canSee(text(editor))), `${name}: "Sudah masuk, lanjutkan" does not open it without a login`);
    ok(await canSee(asleep.locator('#title')), `${name}: a sleeping window has not heard of it`);
    await asleep.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok((await visible(awayTitle(asleep))) && !(await canSee(asleep.locator('#title'))), `${name}: but hides as soon as it is looked at`);
    await asleep.close();
    await logIn(door, A); // the editor may still try to save until then
  });
  for (const [where, [p, secret]] of Object.entries(windows)) {
    ok((await visible(secret)) && (await p.evaluate(() => window.same === true)), `${name}: ${where} comes back by itself for the same teacher`);
  }
  ok((await text(editor).inputValue()) === 'Soal rahasia yang belum tersimpan?', `${name}: with the unsaved text`);
  ok((await paste.locator('#paste-answer').inputValue()) === 'jawaban AI rahasia', `${name}: with what was pasted`);
  ok((await settings.locator('#search').inputValue()) === 'waktu', `${name}: with what was searched for`);
  ok((await quizzes.locator('#quiz-title').inputValue()) === 'Judul yang belum disimpan', `${name}: with the open dialog`);
  for (const [where, p, field] of [['editor', editor, 'q-text'], ['paste', paste, 'paste-answer'], ['Kuis saya', quizzes, 'quiz-title']]) {
    ok(await p.waitForFunction((f) => document.activeElement?.id === f, field, { timeout: 3000 }).then(() => true, () => false), `${name}: and the cursor is back in the field (${where})`);
  }
  await editor.locator('#status').getByText('Tersimpan').waitFor({ timeout: 20_000 }).catch(() => {});
  ok((await stored()) === 'Soal rahasia yang belum tersimpan?', `${name}: and the text is saved after all`);
  await shot(editor, `${name}-editor-kembali`);

  // Masuk yang ditolak tidak menyembunyikan apa pun.
  await expecting('400 (Bad Request)', async () => {
    let asked = 0;
    const count = (r) => r.url().endsWith('/api/me') && asked++;
    settings.on('request', count);
    await door.goto(`${base}/masuk#id_token=palsu&state=palsu`);
    await door.getByRole('alert').waitFor();
    await settings.waitForTimeout(500);
    ok(asked === 0 && (await canSee(settings.locator('#search'))), `${name}: a refused login leaves the other windows alone`);
    settings.off('request', count);
  });

  // Tanpa internet: tetap tersembunyi, dan kembali sendiri. "Keluar" ini tidak sampai ke server.
  await door.goto(`${base}/host?daftar`);
  await button(door, 'Keluar').waitFor();
  await expecting('ERR_INTERNET_DISCONNECTED', async () => {
    await shared.setOffline(true);
    await button(door, 'Keluar').click();
    ok((await visible(button(editor, 'Coba lagi'))) && !(await canSee(text(editor))), `${name}: without internet it stays hidden and offers to try again`);
    await shot(editor, `${name}-editor-tanpa-internet`);
    await shared.setOffline(false);
  });
  ok(await visible(text(editor)), `${name}: and comes back with the internet`);

  // Dialog yang baru muncul selagi halaman tersembunyi tidak boleh menghalangi layar di depannya.
  await expecting('401 (Unauthorized)', async () => {
    let answer;
    const held = new Promise((r) => { answer = r; });
    let arrived;
    const sent = new Promise((r) => { arrived = r; });
    await editor.route(`**/api/quizzes/${id}/questions`, async (route) => {
      if (route.request().method() !== 'PUT') return route.continue();
      arrived();
      await held;
      await route.continue();
    });
    await text(editor).fill('Soal rahasia yang ketiga?');
    if (name === 'hp') { await button(editor, 'Semua soal').click(); }
    await editor.getByRole('link', { name: 'Kuis saya' }).first().click();
    await sent;
    await logOut(door);
    await visible(awayTitle(editor));
    const refusedSave = editor.waitForResponse((r) => r.request().method() === 'PUT');
    answer();
    await refusedSave;
    await editor.locator('[role=alertdialog]').waitFor({ state: 'attached' });
    ok(!(await canSee(editor.locator('[role=alertdialog]'))) && (await goOn(editor).click({ timeout: 3000 }).then(() => true, () => false)), `${name}: a dialog that comes up behind it does not get in the way`);
    await visible(awayTitle(editor));
    await editor.unroute(`**/api/quizzes/${id}/questions`);
  });

  // Pengajar berikutnya: tidak ada yang tersisa, juga tidak di dalam halaman yang tersembunyi, dan tulisannya tidak tersimpan ke akunnya.
  // 403: halaman pengaturan yang tersembunyi menanyakan presetnya, dan server menolak akun lain.
  await expecting('403 (Forbidden)', () => expecting('404 (Not Found)', async () => {
    await logIn(door, B);
    for (const [where, [p]] of Object.entries(windows)) {
      await awayTitle(p).waitFor({ state: 'detached' });
      await p.waitForTimeout(300);
      const rest = await p.evaluate(() => document.body.innerText + [...document.querySelectorAll('input, textarea')].map((e) => e.value).join() + document.body.innerHTML);
      ok(!/rahasia|belum disimpan/i.test(rest), `${name}: the next teacher finds nothing in ${where}`);
    }
    const { quizzes: own } = await send(door, 'GET', '/api/quizzes');
    ok(own.every((q) => !/rahasia/i.test(q.title)) && (await stored()) === undefined, `${name}: nor in their own quizzes`);
    await shot(editor, `${name}-editor-pengajar-berikutnya`);
  }));
  await logOut(door);
  await logIn(door, A);
  ok((await stored()) === 'Soal rahasia yang belum tersimpan?', `${name}: and the quiz of the first teacher is as it was last saved`);
  await shared.close();
}

// Akun yang belum boleh membuka kuis: "Keluar" yang gagal juga mengatakan sebabnya.
const guest = await device({ viewport: { width: 1280, height: 800 } });
// Server uji ini mengizinkan semua akun, jadi jawabannya diubah di sini.
await guest.route('**/api/me', async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), may_host: false } }); });
const visitor = await open(guest, '/host');
email = GUEST;
await enter(visitor).click();
await visible(button(visitor, 'Keluar'));
await expecting('ERR_FAILED', async () => {
  await guest.route('**/api/logout', (route) => route.abort());
  const asked = visitor.waitForResponse((r) => r.url().endsWith('/api/me'));
  await button(visitor, 'Keluar').click();
  await asked;
  await visitor.waitForTimeout(300);
  ok((await canSee(button(visitor, 'Keluar'))) && (await canSee(visitor.getByRole('alert'))), 'an account that may not host is told that "Keluar" did not work');
});
await guest.close();

/** Ada yang masuk di browser ini tanpa jendela lain diberi tahu. */
const silently = async (shared, who) => {
  await shared.clearCookies();
  const token = await shared.request.post(`${base}/api/login/start`).then((r) => r.json()).then(({ url }) => new URL(url).searchParams);
  const id_token = await fetch(`${base}/test/google?${new URLSearchParams({ email: who, nonce: token.get('nonce') })}`).then((r) => r.text());
  ok((await shared.request.post(`${base}/api/login`, { data: { id_token, state: token.get('state') } })).ok(), 'somebody else logs in without a sign to the other windows');
};

// Preset: halaman pengaturan yang ditinggal terbuka tidak menampilkan preset siapa pun sesudah keluar, dan tidak menyimpan ke akun pengajar berikutnya.
{
  const shared = await device({ viewport: { width: 1280, height: 860 } }), mine = await open(shared, '/host'), other = await open(shared, '/host');
  const send = (method, path, data) => shared.request.fetch(base + path, { method, data }).then((r) => r.json());
  const own = async () => (await send('GET', '/api/presets')).own.map((p) => p.name);
  const quizOf = async (title) => (await send('POST', '/api/quizzes', { title })).id;
  const line = (p) => p.locator('[data-preset] > p').innerText(), sheet = (p) => p.locator('dialog');
  const shows = (p, text) => seen(p.locator('[data-preset] > p', { hasText: text }));
  await logIn(mine, A);
  const quizzes = []; // sebelum ada preset untuk kuis baru, jadi semuanya masih bawaan
  for (let i = 1; i <= 4; i++) quizzes.push(await quizOf(`Milik Ani ${i}`));
  await send('POST', '/api/presets', { name: 'Rahasia Ani', values: { time_limit: 40 }, for_new: true });
  const notice = (p) => p.locator('[data-undo] [role=status]').innerText(), copied = await open(shared, '/host?daftar');
  const applied = async (p, quiz) => {
    await p.goto(`${base}/host?atur=${quiz}`);
    await button(p, 'Pilih preset').click();
    await button(p, 'Pakai preset Rahasia Ani').click();
    await p.locator('#status', { hasText: 'Tersimpan' }).waitFor();
  };
  await applied(mine, quizzes[0]);
  await applied(copied, quizzes[1]);
  ok((await notice(mine)) === 'Preset “Rahasia Ani” dipakai.', 'applying a preset says its name');
  await button(mine, 'Pilih preset').click();
  await mine.locator('#preset-name').fill('Ketikan Ani');
  ok((await line(mine)) === 'Preset: Rahasia Ani', 'a teacher sees the own preset');

  const before = problems.length;
  await logOut(other);
  // Seluruh halaman tersembunyi (K-091), dan presetnya juga tidak lagi ada di dalamnya.
  const inside = (p, text) => p.locator('[data-preset] > p', { hasText: text }).waitFor({ state: 'attached', timeout: 10_000 }).then(() => true, () => false);
  ok((await visible(awayTitle(mine))) && !(await canSee(mine.locator('[data-preset]'))), 'logging out in another window hides the presets with the page');
  ok((await inside(mine, 'kamu sudah keluar')) && (await mine.locator('#preset-name').count()) === 0 && !(await mine.content()).includes('Rahasia Ani'), 'and nothing of them stays inside the hidden page');
  ok((await mine.locator('[data-undo] [role=status]').textContent()) === 'Preset dipakai.', 'also in the notice with "Urungkan"');
  ok((await mine.locator('[data-preset] a').getAttribute('href')) === `/host?atur=${quizzes[0]}`, 'the way to log in leads back to this quiz');
  await shot(mine, 'preset-sesudah-keluar');
  await logIn(other, A);
  ok((await seen(mine.locator('#preset-name'))) && (await mine.locator('#preset-name').inputValue()) === 'Ketikan Ani' && (await line(mine)) === 'Preset: Rahasia Ani', 'they come back for the same teacher, with what was typed');
  ok((await notice(mine)) === 'Preset “Rahasia Ani” dipakai.', 'and so does the name in the notice');
  ok(await mine.evaluate(() => document.querySelector('dialog[open]').contains(document.activeElement)), 'and the keyboard is in the dialog again');

  await logOut(other);
  await logIn(other, B);
  for (const p of [mine, copied]) {
    ok((await visible(p.getByText('Kuis ini tidak ada. Mungkin sudah dihapus.'))) && (await p.locator('[data-preset], [data-undo], dialog').count()) === 0 && !/Rahasia Ani|Ketikan Ani/.test(await p.content()), 'the next teacher finds nothing of them');
  }

  // Browser yang tidak memberi tahu jendela lain: halamannya tetap terbuka, dan server sendiri yang menjaga presetnya.
  const way = (p, name) => p.locator('[data-preset]').getByRole('link', { name, exact: true });
  await logOut(other);
  await logIn(other, A);
  await applied(mine, quizzes[2]);
  await applied(copied, quizzes[3]);
  await silently(shared, B);
  for (const p of [mine, copied]) {
    await button(p, 'Pilih preset').click();
    ok((await shows(p, 'akun lain sedang masuk')) && (await sheet(p).count()) === 0 && !(await p.content()).includes('Rahasia Ani'), 'the server does not show them to the next teacher either');
  }
  ok((await notice(mine)) === 'Preset dipakai.', 'nor does the notice name one');
  await mine.setViewportSize({ width: 360, height: 780 });
  await shot(mine, 'preset-akun-lain-hp');
  ok(await mine.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'and the page fits a phone');
  await mine.setViewportSize({ width: 1280, height: 860 });
  await shot(mine, 'preset-akun-lain');
  const link = way(mine, 'Ganti akun di tab baru');
  if (await seen(link)) {
    const [tab] = await Promise.all([shared.waitForEvent('page'), link.click()]);
    ok(await seen(button(tab, 'Keluar')), 'the way to change the account leads to a page with "Keluar"');
    await tab.close();
  } else ok(false, 'there is a way to change the account');
  await send('POST', '/api/presets', { name: 'Rahasia Budi', values: {} });
  await button(mine, 'Coba lagi').click();
  await mine.waitForLoadState('networkidle');
  ok((await shows(mine, 'akun lain sedang masuk')) && !(await mine.content()).includes('Rahasia Budi'), 'and the page that was left open does not show theirs');
  ok(JSON.stringify(await own()) === '["Rahasia Budi"]', 'they have only their own');
  await button(mine, 'Urungkan').click();
  ok((await seen(mine.getByText('Semua masih memakai aturan bawaan.'))) && (await mine.locator('[data-undo]').count()) === 0, '"Urungkan" still works there');
  await copied.getByLabel('Tanya keyakinan').first().click();
  await button(copied, 'Simpan sebagai kuis baru').click();
  await button(copied, 'Pilih preset').waitFor();
  ok((await notice(copied)) === 'Preset dipakai.' && !(await copied.content()).includes('Rahasia Ani'), 'nor does the name come back when they save the page as their own quiz');
  const fresh = await send('GET', `/api/quizzes/${await quizOf('Milik Budi')}/settings`);
  ok(Object.keys(fresh.values).length === 0, 'and a new quiz of theirs does not start with the preset of the teacher before');

  // Juga untuk simpan yang sudah diketik.
  await other.goto(`${base}/host?atur=${await quizOf('Milik Budi 2')}`);
  await button(other, 'Pilih preset').click();
  await other.locator('#preset-name').fill('Titipan Budi');
  await silently(shared, A);
  await button(other, 'Simpan preset').click();
  ok((await shows(other, 'akun lain sedang masuk')) && (await sheet(other).count()) === 0, 'a save from the page of another teacher is refused');
  ok(JSON.stringify(await own()) === '["Rahasia Ani"]', 'and nothing was added to the presets of the one who is logged in');
  for (let i = problems.length; i-- > before;) if (/status of (401|403|404)/.test(problems[i])) problems.splice(i, 1); // the refusals themselves
  await shared.close();
}

// Gambar soal: "Simpan sebagai kuis baru" di halaman yang ditinggal terbuka. Akun yang sama tetap punya gambarnya; akun berikutnya mendapat semuanya kecuali gambar itu.
{
  const shared = await device({ viewport: { width: 1280, height: 860 } }), mine = await open(shared, '/host');
  const send = (method, path, data) => shared.request.fetch(base + path, { method, data }).then((r) => r.json());
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const picture = async () => (await send('POST', '/api/images', png)).key;
  const q = (text, image) => ({ type: 'true_false', text, options: ['Benar', 'Salah'], correct: 1, explanation: '', ...(image && { image }) });
  const quizOf = async (title, questions) => {
    const { id } = await send('POST', '/api/quizzes', { title }), { revision } = await send('GET', `/api/quizzes/${id}/questions`);
    await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions });
    return id;
  };
  const before = problems.length, saved = () => mine.locator('#status', { hasText: 'Tersimpan' }).waitFor();
  const read = async () => { const id = new URL(mine.url()).searchParams.get('edit'); return [id, (await send('GET', `/api/quizzes/${id}/questions`)).questions]; };
  const asNew = async (text) => {
    await mine.locator('#q-explanation').fill(text);
    await button(mine, 'Simpan sebagai kuis baru').click();
    await mine.getByText('Tulisanmu sekarang ada di kuis baru').waitFor();
    await saved();
  };
  await logIn(mine, A);
  const pictures = [await picture(), await picture(), await picture()];
  const first = await quizOf('Bergambar', [q('Satu', pictures[0]), q('Dua', pictures[1]), q('Tiga'), q('Empat', pictures[2])]);
  await mine.goto(`${base}/host?edit=${first}`);
  await button(mine, 'Ganti gambar soal ini').waitFor();
  await send('DELETE', `/api/quizzes/${first}`);
  await asNew('Dari Ani');
  const [second, whole] = await read();
  ok(JSON.stringify(whole.map((x) => x.image)) === JSON.stringify([pictures[0], pictures[1], undefined, pictures[2]]) && !(await mine.getByText('tidak ikut tersimpan').count()), 'the same teacher keeps all images in the new quiz');

  await mine.locator('ol button').nth(3).click();
  await button(mine, 'Hapus gambar soal ini').click(); // "Kembalikan" tidak boleh membawanya ke akun berikutnya
  await saved();
  await mine.locator('ol button').nth(0).click();
  await silently(shared, B); // kalau diberi tahu, halamannya sudah bersih (K-091)
  await asNew('Terakhir');
  const [third, rest] = await read(), list = (await send('GET', '/api/quizzes')).quizzes;
  ok(third !== second && rest.map((x) => x.text).join() === 'Satu,Dua,Tiga,Empat' && rest[0].explanation === 'Terakhir' && rest.every((x) => !x.image), 'the next teacher gets every question, without the images');
  ok(await seen(mine.getByText('2 gambar tidak ikut tersimpan')), 'and hears how many images are missing');
  ok(list.length > 0 && list.every((x) => x.questions > 0 || !x.title.includes('Bergambar')), 'no empty quiz is left behind');
  ok((await button(mine, 'Kembalikan').count()) === 0 && (await mine.getByText('belum tersimpan').count()) === 0, 'nothing on the page brings an image of the other account back');
  await shot(mine, 'gambar-akun-lain');
  await mine.setViewportSize({ width: 360, height: 780 });
  await shot(mine, 'gambar-akun-lain-hp');
  await mine.setViewportSize({ width: 1280, height: 860 });
  await mine.locator('#q-image input').setInputFiles({ name: 'titik.png', mimeType: 'image/png', buffer: png });
  await button(mine, 'Ganti gambar soal ini').waitFor({ timeout: 5000 }).catch(() => {});
  await saved().catch(() => {});
  ok(Boolean((await read())[1][0].image), 'and an image that they add goes to their own account');
  for (let i = problems.length; i-- > before;) if (/status of (401|403|404|422)/.test(problems[i])) problems.splice(i, 1); // the refusals themselves
  await shared.close();
}

// Gambar soal dan jendela yang tersembunyi (K-019b dan K-091): gambar yang sudah ada, yang masuk selagi tersembunyi, yang gagal, dan yang ditolak karena sudah keluar.
{
  const shared = await device({ viewport: { width: 1280, height: 860 } }), door = await open(shared, '/host');
  await logIn(door, A);
  const send = (method, path, data) => shared.request.fetch(base + path, { method, data }).then((r) => r.json());
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const { id } = await send('POST', '/api/quizzes', { title: 'Gambar rahasia' }), { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  const { key } = await send('POST', '/api/images', png);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions: ['Satu', 'Dua', 'Tiga', 'Empat'].map((text, i) => ({ type: 'true_false', text, options: ['Benar', 'Salah'], correct: 1, explanation: '', ...(i === 0 && { image: key }) })) });
  const images = async () => (await send('GET', `/api/quizzes/${id}/questions`)).questions.map((q) => q.image);
  const page = await open(shared, `/host?edit=${id}`), field = page.locator('#q-image'), again = field.getByRole('button', { name: 'Coba lagi' });
  await button(page, 'Ganti gambar soal ini').waitFor();

  /**
   * Cara tiap unggahan berjalan: "putus" gagal, "sesudah" menunggu "go" sesudah server menerimanya, dan "sebelum" menunggu "go" sebelum dikirim, seperti foto
   * besar yang masih diperkecil.
   */
  await page.evaluate(() => { const real = createImageBitmap; window.createImageBitmap = async (file) => { if (window.slow) { window.slow = false; await new Promise((r) => { window.shrunk = r; }); } return real(file); }; });
  const turns = [], answers = [];
  let asked = 0;
  await page.route('**/api/images?*', async (route) => {
    asked++;
    const turn = turns.shift();
    if (turn?.way === 'putus') return route.abort();
    const response = await route.fetch();
    answers.push([response.status(), await response.json()]);
    if (turn?.way === 'sesudah') { turn.arrived(); await turn.held; }
    await route.fulfill({ response }).catch(() => {}); // halamannya boleh sudah pergi
  });
  const upload = async (question, way) => {
    const turn = { way }, before = asked;
    turn.held = new Promise((r) => { turn.go = r; });
    const stored = new Promise((r) => { turn.arrived = r; });
    if (way === 'sebelum') { turn.go = () => page.evaluate(() => window.shrunk()); await page.evaluate(() => { window.slow = true; }); } else if (way) turns.push(turn);
    await page.locator('ol button').nth(question - 1).click();
    await page.getByText(`Soal ${question} dari 4`).first().waitFor();
    await field.locator('input').setInputFiles({ name: 'titik.png', mimeType: 'image/png', buffer: png });
    if (way === 'sebelum') await page.waitForFunction(() => window.shrunk);
    else for (const end = Date.now() + 5000; asked === before && Date.now() < end;) await page.waitForTimeout(50);
    if (way === 'sesudah') await stored;
    if (way === 'putus') await again.waitFor();
    return turn;
  };
  const warns = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  /** Tempel dan seret ke tempat yang sekarang terbuka di layar. */
  const give = () => page.evaluate((b) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'titik.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    for (const [x, y] of [[640, 200], [640, 430], [640, 600]]) document.elementFromPoint(x, y)?.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, png.toString('base64'));
  const trouble = () => canSee(page.getByText(/Gambar gagal|Gambar belum terunggah|Mengunggah/));
  const secret = async () => (await canSee(page.locator('img[src*="/media/"], #q-image'))) || (await trouble());

  await expecting('ERR_FAILED', () => expecting('401 (Unauthorized)', async () => {
    const lands = await upload(2, 'sesudah');
    await upload(3, 'putus');
    const late = await upload(4, 'sebelum');
    await logOut(door);
    ok((await visible(awayTitle(page))) && !(await secret()), 'images: a logout elsewhere hides the image, the uploads, and what went wrong');
    ok(await warns(), 'images: closing the hidden page warns about them');
    lands.go();
    const refusal = page.waitForResponse((r) => r.url().includes('/api/images') && r.status() === 401);
    await late.go();
    await refusal;
    await page.waitForTimeout(500);
    ok(!(await secret()) && (await warns()), 'images: also after one has landed and one was refused');
    const before = asked;
    await give();
    await page.waitForTimeout(500);
    ok(asked === before, 'images: nothing can be pasted or dropped into the hidden page');
    await shot(page, 'gambar-tersembunyi');
    await logIn(door, A);
  }));
  await awayTitle(page).waitFor({ state: 'detached' });
  ok(await visible(button(page, 'Ganti gambar soal ini')), 'images: for the same teacher, the one that was refused goes again by itself');
  ok(await page.waitForFunction(() => document.activeElement?.id === 'q-image', null, { timeout: 3000 }).then(() => true, () => false), 'images: and the keyboard stays at the image');
  await page.locator('ol button').nth(2).click();
  ok(await visible(again), 'images: the one that failed for another reason is still there');
  await again.click().catch(() => {});
  ok(await visible(button(page, 'Ganti gambar soal ini')), 'images: and can be tried again');
  await page.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 20_000 }).catch(() => {});
  const all = await images();
  ok(all[0] === key && all.every(Boolean) && new Set(all).size === 4, 'images: no image is lost');

  // Masuknya kedaluwarsa, dan pengajarnya memakai tautan di samping gambarnya.
  await expecting('401 (Unauthorized)', async () => {
    await shared.clearCookies();
    await upload(1);
    const [tab] = await Promise.all([shared.waitForEvent('page'), field.getByRole('link').click()]);
    email = A;
    await enter(tab).click();
    ok((await visible(button(page, 'Ganti gambar soal ini'))) && !(await trouble()), 'images: after logging in with the link beside it, an image that was refused goes again by itself');
    ok(await page.waitForFunction(() => document.activeElement?.id === 'q-image', null, { timeout: 3000 }).then(() => true, () => false), 'images: and the keyboard is still at the image');
    await tab.close();
    await page.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 20_000 }).catch(() => {});
    const now = await images();
    ok(Boolean(now[0]) && now[0] !== key, 'images: and is saved');
    all[0] = now[0];
  });

  // Pengajar berikutnya: unggahan yang terlambat ditolak, dan yang sudah diterima server tetap milik pengajar pertama.
  await expecting('ERR_FAILED', () => expecting('40', async () => {
    const lands = await upload(2, 'sesudah');
    await upload(3, 'putus');
    const late = await upload(4, 'sebelum'), theirs = answers.at(-1)[1].key; // yang diterima server untuk soal 2
    await logOut(door);
    await visible(awayTitle(page));
    await logIn(door, B);
    await visible(page.getByText('Kuis ini tidak ada. Mungkin sudah dihapus.'));
    lands.go();
    await late.go(); // sampai ke server dengan akun yang sekarang masuk
    await page.waitForTimeout(1000);
    const [status, { error }] = answers.at(-1), before = asked;
    ok(status === 403 && error === 'other_account', `images: an upload that is still waiting is refused for the next teacher (${status}, ${error})`);
    await give();
    await page.waitForTimeout(500);
    ok(asked === before && !(await page.evaluate(() => /media\/|q-image|Gambar/.test(document.body.innerHTML))) && !(await warns()), 'images: they find no image, message, or place to paste one');
    const own = await send('POST', '/api/quizzes', { title: 'Milik Budi' }), empty = await send('GET', `/api/quizzes/${own.id}/questions`);
    const taken = await send('PUT', `/api/quizzes/${own.id}/questions`, { revision: empty.revision, questions: [{ type: 'true_false', text: 'x', options: ['Benar', 'Salah'], correct: 1, image: theirs }] });
    ok(taken.issues?.[0].code === 'image_unknown', 'images: and the one that had arrived is not in their account');
    await shot(page, 'gambar-pengajar-berikutnya');
  }));
  await logOut(door);
  await logIn(door, A);
  ok(JSON.stringify(await images()) === JSON.stringify(all), 'images: the quiz of the first teacher is as it was last saved');
  await shared.close();
}

// Pengajar yang memakai HP, lalu keluar di tab lain.
const teacher = await open(phone, '/host');
await logIn(teacher, B);
await teacher.goto(`${base}/host?kuis=0`);
await button(teacher, 'Buka ruang tunggu').click();
await button(teacher, 'Tutup ruang').waitFor();
const tab = await open(phone, '/host');
await logOut(tab);
ok(await seen(enter(teacher)), 'the same on a phone');
ok(await teacher.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'and the login page fits its screen');
await shot(teacher, 'hp-sesudah-keluar');

await browser.close();
console.log(problems.length ? `\n${problems.length} masalah:\n${problems.join('\n')}` : '\nSemua lolos');
process.exit(problems.length ? 1 : 0);
