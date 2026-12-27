#!/usr/bin/env node
// Mencoba laptop yang dipakai bergantian oleh dua pengajar, dengan login menyala. Skrip ini menyalakan servernya sendiri (perlu Go) dari tes
// TestServeLoginForBrowsers, yang juga menjadi pengganti Google. Halamannya harus sudah dibuat: npm run build di web/.
//   PW=<folder playwright-core> node main-masuk.mjs [--out DIR]   (PORT=3119 untuk port lain)
// Yang diperiksa: keluar di satu jendela menutup kuis di jendela lain, juga layar akhirnya; muat ulang, tombol kembali, dan /host?lanjut tidak membukanya
// lagi; pengajar berikutnya tidak ditawari dan ditolak; pengajar pertama bisa melanjutkan sesudah masuk lagi, juga bila pengajar berikutnya membuka ruang
// sendiri; layar akhir yang sudah ditutup server dan jendela yang masuknya sudah kedaluwarsa juga tertutup;
// gambar soal yang tidak ikut ke akun berikutnya; preset tersembunyi begitu pengajarnya keluar, juga namanya di pemberitahuan "Urungkan", dan halaman yang tertinggal tidak menyentuh preset pengajar berikutnya; masuk yang ditolak dan keluar tanpa internet tidak mengganggu kuis; layar akhir kembali sesudah masuk lagi.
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
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => { const m = JSON.parse(payload); if (m.type === 'error') page.refused = m.error; if (m.type === 'state') page.states = (page.states ?? 0) + 1; }));
  await page.goto(base + path);
  return page;
};
const seen = (l) => l.waitFor({ timeout: 10_000 }).then(() => true, () => false);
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

const A = 'ani@example.com', B = 'budi@example.com';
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
await laptop.unroute('**/api/logout');
await one.goto(`${base}/host?daftar`);
await enter(one).waitFor();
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
  await laptop.setOffline(false);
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
await logIn(two, B);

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

// Preset: halaman pengaturan yang ditinggal terbuka tidak menampilkan preset siapa pun sesudah keluar, dan tidak menyimpan ke akun pengajar berikutnya.
{
  const shared = await device({ viewport: { width: 1280, height: 860 } }), mine = await open(shared, '/host'), other = await open(shared, '/host');
  const send = (method, path, data) => shared.request.fetch(base + path, { method, data }).then((r) => r.json());
  const own = async () => (await send('GET', '/api/presets')).own.map((p) => p.name);
  const quizOf = async (title) => (await send('POST', '/api/quizzes', { title })).id;
  const line = (p) => p.locator('[data-preset] > p').innerText(), sheet = (p) => p.locator('dialog');
  const shows = (p, text) => seen(p.locator('[data-preset] > p', { hasText: text }));
  await logIn(mine, A);
  const quizzes = [await quizOf('Milik Ani'), await quizOf('Milik Ani 2')];
  await send('POST', '/api/presets', { name: 'Rahasia Ani', values: { time_limit: 40 }, for_new: true });
  const notice = (p) => p.locator('[data-undo] [role=status]').innerText(), copied = await open(shared, '/host?daftar');
  for (const [i, p] of [mine, copied].entries()) {
    await p.goto(`${base}/host?atur=${quizzes[i]}`);
    await button(p, 'Pilih preset').click();
    await button(p, 'Pakai preset Rahasia Ani').click();
    await p.locator('#status', { hasText: 'Tersimpan' }).waitFor();
  }
  ok((await notice(mine)) === 'Preset “Rahasia Ani” dipakai.', 'applying a preset says its name');
  await button(mine, 'Pilih preset').click();
  await mine.locator('#preset-name').fill('Ketikan Ani');
  ok((await line(mine)) === 'Preset: Rahasia Ani', 'a teacher sees the own preset');

  await other.goto(`${base}/host?daftar`);
  const before = problems.length;
  await button(other, 'Keluar').click();
  await enter(other).waitFor();
  ok((await shows(mine, 'kamu sudah keluar')) && (await sheet(mine).count()) === 0 && !(await mine.content()).includes('Rahasia Ani'), 'logging out in another window hides the presets');
  ok((await notice(mine)) === 'Preset dipakai.', 'also in the notice with "Urungkan"');
  const way = (p, name) => p.locator('[data-preset]').getByRole('link', { name, exact: true });
  ok((await way(mine, 'Masuk di tab baru').getAttribute('href')) === `/host?atur=${quizzes[0]}`, 'the way to log in leads back to this quiz');
  await shot(mine, 'preset-sesudah-keluar');
  await logIn(other, A);
  ok((await seen(sheet(mine))) && (await mine.locator('#preset-name').inputValue()) === 'Ketikan Ani' && (await line(mine)) === 'Preset: Rahasia Ani', 'they come back for the same teacher, with what was typed');
  ok((await notice(mine)) === 'Preset “Rahasia Ani” dipakai.', 'and so does the name in the notice');

  await other.goto(`${base}/host?daftar`);
  await button(other, 'Keluar').click();
  await logIn(other, B);
  ok((await shows(mine, 'akun lain sedang masuk')) && !(await mine.content()).includes('Rahasia Ani'), 'the next teacher does not see them');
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

  // Browser yang tidak memberi tahu jendela lain: server sendiri yang menolak.
  await other.goto(`${base}/host?atur=${await quizOf('Milik Budi 2')}`);
  await button(other, 'Pilih preset').click();
  await other.locator('#preset-name').fill('Titipan Budi');
  await shared.clearCookies();
  const token = await shared.request.post(`${base}/api/login/start`).then((r) => r.json()).then(({ url }) => new URL(url).searchParams);
  const id_token = await fetch(`${base}/test/google?${new URLSearchParams({ email: A, nonce: token.get('nonce') })}`).then((r) => r.text());
  ok((await shared.request.post(`${base}/api/login`, { data: { id_token, state: token.get('state') } })).ok(), 'somebody else logs in without a sign to the other windows');
  await button(other, 'Simpan preset').click();
  ok((await shows(other, 'akun lain sedang masuk')) && (await sheet(other).count()) === 0, 'a save from the page of another teacher is refused');
  ok(JSON.stringify(await own()) === '["Rahasia Ani"]', 'and nothing was added to the presets of the one who is logged in');
  for (let i = problems.length; i-- > before;) if (/status of (401|403|404)/.test(problems[i])) problems.splice(i, 1); // the refusals themselves
  await shared.close();
}

// Gambar soal: "Simpan sebagai kuis baru" di halaman yang ditinggal terbuka. Akun yang sama tetap punya gambarnya; akun berikutnya mendapat semuanya kecuali gambar itu.
{
  const shared = await device({ viewport: { width: 1280, height: 860 } }), mine = await open(shared, '/host'), other = await open(shared, '/host');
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
  await other.goto(`${base}/host?daftar`);
  await button(other, 'Keluar').click();
  await logIn(other, B);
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
