#!/usr/bin/env node
// Mencoba laptop yang dipakai bergantian oleh dua pengajar, dengan login menyala. Skrip ini menyalakan servernya sendiri (perlu Go) dari tes
// TestServeLoginForBrowsers, yang juga menjadi pengganti Google. Halamannya harus sudah dibuat: npm run build di web/.
//   PW=<folder playwright-core> node main-masuk.mjs [--out DIR]   (PORT=3119 untuk port lain)
// Yang diperiksa: keluar di satu jendela menutup kuis di jendela lain, juga layar akhirnya; muat ulang, tombol kembali, dan /host?lanjut tidak membukanya
// lagi; pengajar berikutnya tidak ditawari dan ditolak; pengajar pertama bisa melanjutkan sesudah masuk lagi.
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
const one = await open(laptop, '/host');
await logIn(one, A);
await one.goto(`${base}/host?kuis=0`);
await button(one, 'Buka ruang tunggu').click();
await button(one, 'Tutup ruang').waitFor();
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

await logOut(two);
await logIn(two, A);
ok(await seen(resume(two)), 'the first teacher is offered the game again after logging in');
await shot(two, 'laptop-pengajar-pertama-kembali');
await resume(two).click();
ok(await seen(button(two, 'Tutup ruang')), 'and continues it');

// Layar akhir: juga hilang sesudah keluar. Perlu satu pemain, karena ruang tunggu yang ditutup tidak punya layar akhir.
const phone = await device({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
const player = await open(phone, '/');
const code = await two.evaluate(() => JSON.parse(localStorage.getItem('kuis:host')).code);
await player.getByLabel('Kode').fill(code);
await player.getByLabel('Nama panggilan').fill('Citra');
await player.getByRole('button', { name: 'Masuk', exact: true }).click();
await player.getByText('Kamu sudah masuk.').first().waitFor();
await two.getByRole('button', { name: /^Mulai/ }).click();
await two.getByRole('button', { name: /^Tutup soal/ }).waitFor();
await button(two, 'Akhiri kuis').click();
await two.getByRole('alertdialog').or(two.getByRole('dialog')).getByRole('button', { name: 'Akhiri kuis' }).click();
const final = (p) => button(p, 'Kembali ke Kuis saya');
await final(two).waitFor();
await two.reload();
ok(await seen(final(two)), 'the final screen loads again for its teacher');
await one.goto(`${base}/host`);
await logOut(one);
ok((await seen(enter(two))) && (await game(two).count()) === 0, 'logging out closes the final screen in the other window');
await refused(two, () => two.reload(), 'login_required', enter, 'and a reload does not open it');
await logIn(one, B);
await refused(two, () => two.reload(), 'not_yours', list, 'nor for the next teacher');
ok((await player.locator('main').isVisible()) && !(await player.getByText('Koneksi terputus').isVisible()), 'the player stays connected');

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
