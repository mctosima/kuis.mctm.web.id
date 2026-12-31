#!/usr/bin/env node
// Mencoba "Ajukan jadi host" dan halaman Admin (K-013) dengan dua akun di dua perangkat. Seperti main-masuk.mjs, skrip ini menyalakan servernya sendiri
// (perlu Go) dari tes TestServeLoginForBrowsers. Halamannya harus sudah dibuat: npm run build di web/.
//   PW=<folder playwright-core> node main-host.mjs [--out DIR]   (PORT=3121 untuk port lain)
// Yang diperiksa: permintaan ditutup sampai admin membukanya; isian kosong; menunggu; admin yang masuk dari tautan email kembali ke halaman Admin;
// setujui, tolak, dan cabut akses; pengajar yang dicabut aksesnya masih bisa menyelesaikan kuisnya; halaman Admin yang basi tidak menimpa keputusan baru;
// akun lain tidak bisa membuka halaman Admin; tidak ada yang melebar di HP, di laptop, terang dan gelap.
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
const port = process.env.PORT ?? '3120', base = `http://localhost:${port}`;
const problems = [], ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) problems.push(m); };

const server = spawn('go', ['test', '-count=1', '-timeout=5m', '-run=^TestServeLoginForBrowsers$', '.'], {
  cwd: join(dirname(fileURLToPath(import.meta.url)), '../../../server'), env: { ...process.env, KUIS_LOGIN_TEST_PORT: port },
  detached: true, stdio: ['ignore', 'pipe', 'inherit'],
});
let log = '';
server.stdout.on('data', (d) => { log += d; });
process.on('exit', () => { try { process.kill(-server.pid); } catch { /* sudah berhenti */ } });
for (const end = Date.now() + 120_000; !(await fetch(`${base}/version`).then((r) => r.ok, () => false)); await new Promise((r) => setTimeout(r, 200))) {
  if (server.exitCode !== null || Date.now() > end) { console.error('Server tidak menyala.', log); process.exit(1); }
}

const browser = await chromium.launch({ executablePath: chrome(), args: argumen });
/** cancel: batal sekali di halaman Google, lalu masuk. */
async function open(email, options, path = '/host', cancel = false) {
  const context = await browser.newContext({ locale: 'id-ID', deviceScaleFactor: 2, ...options });
  await context.route('https://accounts.google.com/**', async (route) => { // Google: langsung kembali ke /masuk
    const q = new URL(route.request().url()).searchParams;
    if (cancel) { cancel = false; return route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}#${new URLSearchParams({ error: 'access_denied', state: q.get('state') })}` } }); }
    const token = await fetch(`${base}/test/google?${new URLSearchParams({ email, nonce: q.get('nonce') })}`).then((r) => r.text());
    await route.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}#${new URLSearchParams({ id_token: token, state: q.get('state') })}` } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => problems.push(e.message));
  // Jawaban "tidak" dari server memang diuji, tetapi hanya untuk alamat permintaan dan halaman Admin.
  page.on('console', (m) => m.type() === 'error' && !/\/api\/(host-request|admin\/hosts)/.test(m.location().url) && problems.push(`${m.text()} (${m.location().url})`));
  await page.goto(base + path);
  const twice = cancel;
  await button(page, 'Masuk dengan Google').click();
  if (twice) { await page.waitForURL('**/host?daftar'); await button(page, 'Masuk dengan Google').click(); }
  return page;
}
const button = (p, name) => p.getByRole('button', { name, exact: true });
const title = (p, name) => p.getByRole('heading', { level: 1, name });
const seen = (l) => l.first().waitFor().then(() => true, () => false);
/** Di HP juga pada layar tersempit. Dibandingkan dengan lebar yang diminta, karena browser HP memperkecil halaman yang terlalu lebar. */
const fits = async (p, m) => {
  const size = p.viewportSize();
  for (const width of size.width < 500 ? [320, size.width] : [size.width]) {
    await p.setViewportSize({ ...size, width });
    // Juga dengan Inter, yang dipakai perangkat selain Apple dan lebih lebar.
    const wide = await p.evaluate(async () => {
      const root = document.documentElement, before = root.scrollWidth, style = document.head.appendChild(document.createElement('style'));
      style.textContent = '* { font-family: "Inter Variable" !important }';
      root.getBoundingClientRect();
      await document.fonts.ready;
      const inter = root.scrollWidth;
      style.remove();
      return Math.max(before, inter);
    });
    ok(wide <= width, `${m} fits ${width} px (${wide})`);
  }
};
const shot = async (p, name) => { await fits(p, name); await p.screenshot({ path: join(out, `${name}.png`), fullPage: true }); };
const phone = { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true }, laptop = { viewport: { width: 1280, height: 800 } };
const focus = (p) => p.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('role') || document.activeElement?.tagName);
const part = (p, name) => p.locator('section', { has: p.getByRole('heading', { level: 2, name: new RegExp(`^${name}`) }) });

const teacher = await open('player-rina@example.com', phone);
ok(await seen(title(teacher, 'Akun ini belum bisa membuka kuis')) && !(await teacher.getByLabel('Nama lengkap').count()), 'while it is closed, there is no form');
await shot(teacher, 'hp-ditutup');

const admin = await open('admin@example.com', laptop, '/admin', true);
ok(await seen(title(admin, 'Admin')) && new URL(admin.url()).pathname === '/admin', 'the link in the mail still opens the Admin page after logging in, also after cancelling once');
const accept = admin.getByRole('switch', { name: 'Terima permintaan jadi host' });
ok(!(await accept.isChecked()), 'it is closed at first');
await shot(admin, 'laptop-admin-kosong');
await accept.click();
ok(await seen(admin.getByText('Permintaan jadi host sekarang diterima.')) && await accept.isChecked(), 'the admin opens it');

const ask = async (p, name, institution) => {
  await p.reload();
  await p.getByLabel('Nama lengkap').fill(name);
  await p.getByLabel('Sekolah, kampus, atau instansi').fill(institution);
  await button(p, 'Ajukan jadi host').click();
  return seen(title(p, 'Permintaanmu sedang diperiksa'));
};
await teacher.reload();
ok(await seen(title(teacher, 'Ajukan jadi host')), 'now there is a form');
await shot(teacher, 'hp-formulir');
await button(teacher, 'Ajukan jadi host').click();
ok(await seen(teacher.getByText('Isi nama lengkapmu.')) && await teacher.evaluate(() => document.activeElement?.id === 'ask-name'), 'an empty name is refused, and the keyboard goes there');
await teacher.getByLabel('Nama lengkap').fill('Rina');
await button(teacher, 'Ajukan jadi host').click();
ok(await seen(teacher.getByText('Isi nama sekolah, kampus, atau instansimu.')), 'and so is an empty institution');
await shot(teacher, 'hp-formulir-salah');
ok(await ask(teacher, 'Rina Hartati', 'SMA Negeri 1 Contoh'), 'a request is sent');
ok(await focus(teacher) === 'page-title', 'and the keyboard goes to the new title');
await teacher.reload();
ok(await seen(teacher.getByText('SMA Negeri 1 Contoh')), 'and still waits after a reload');
await shot(teacher, 'hp-menunggu');

const long = await open('player-panjang@example.com', { ...laptop, colorScheme: 'dark' });
await seen(title(long, 'Ajukan jadi host'));
await shot(long, 'laptop-formulir-gelap');
ok(await ask(long, 'N'.repeat(100), 'Sekolah Menengah Kejuruan '.repeat(3).trim()), 'long answers are accepted');
await shot(long, 'laptop-menunggu-gelap');

await admin.reload();
ok(await seen(part(admin, 'Menunggu persetujuan').getByText('Rina Hartati')), 'the admin sees who asked');
await shot(admin, 'laptop-admin-menunggu');
const stale = await admin.context().newPage(); // jendela kedua, yang tidak tahu keputusan jendela pertama
await stale.setViewportSize(phone.viewport);
await stale.emulateMedia({ colorScheme: 'dark' });
await stale.goto(`${base}/admin`);
await seen(title(stale, 'Admin'));
await seen(stale.getByText('Rina Hartati'));
await shot(stale, 'hp-admin-gelap');
const fresh = await open('player-baru@example.com', phone); // sesudah halaman Admin dibuka
await seen(title(fresh, 'Ajukan jadi host'));
const double = await fresh.context().newPage(); // formulir yang sama di jendela kedua
await double.goto(`${base}/host`);
await double.getByLabel('Nama lengkap').fill('Budi Baru');
await double.getByLabel('Sekolah, kampus, atau instansi').fill('SMK Contoh');
ok(await ask(fresh, 'Budi Baru', 'SMK Contoh'), 'somebody else asks in the meantime');
await button(double, 'Ajukan jadi host').click();
ok(await seen(title(double, 'Permintaanmu sedang diperiksa')) && await focus(double) === 'page-title', 'sending it again in another window shows that it waits, and the keyboard goes there');
await fresh.context().close();
await button(admin, 'Setujui Rina Hartati').click();
ok(await seen(part(admin, 'Host').getByText('Rina Hartati')) && await seen(admin.getByText('Rina Hartati sekarang bisa membuka kuis.')), 'approving moves the account to the hosts');
ok(await seen(part(admin, 'Menunggu persetujuan').getByText('Budi Baru')), 'and shows who asked in the meantime');
await button(stale, 'Tolak Rina Hartati').click();
ok(await seen(stale.getByText('sudah berubah di jendela lain')) && await seen(part(stale, 'Host').getByText('Rina Hartati')), 'a page that is out of date cannot refuse it any more, and shows the new list');
ok(await focus(stale) === 'trouble', 'and the keyboard goes to the reason');
await button(admin, `Tolak ${'N'.repeat(100)}`).click();
ok(await seen(part(admin, 'Ditolak atau dicabut').getByText('N'.repeat(100))), 'refusing works');
await button(long, 'Periksa lagi').click();
ok(await seen(title(long, 'Permintaanmu belum disetujui')) && await seen(long.getByText('Kamu bisa mengajukan lagi mulai')), 'and the account sees since when it can ask again');
await shot(long, 'laptop-ditolak-gelap');
await long.goto(`${base}/admin`);
ok(await seen(title(long, 'Permintaanmu belum disetujui')), 'the Admin page is not for others');

// Permintaan ditutup selagi orang ketiga mengisi formulirnya.
const late = await open('player-telat@example.com', phone);
await late.getByLabel('Nama lengkap').fill('Telat');
await late.getByLabel('Sekolah, kampus, atau instansi').fill('SMP Contoh');
await accept.click();
await seen(admin.getByText('Permintaan baru tidak diterima lagi.'));
await button(late, 'Ajukan jadi host').click();
ok(await seen(late.getByText('sedang tidak menerima permintaan')) && await seen(title(late, 'Akun ini belum bisa membuka kuis')), 'closing it while somebody fills in the form tells them so');
ok(await focus(late) === 'page-title', 'and the keyboard goes there');
await late.context().close();
await accept.click();
await seen(admin.getByText('Permintaan jadi host sekarang diterima.'));

await button(teacher, 'Periksa lagi').click();
ok(await seen(title(teacher, 'Kuis saya')) && !(await teacher.getByRole('link', { name: 'Admin' }).count()), 'the new host has "Kuis saya", without a link to the Admin page');
await teacher.goto(`${base}/admin`);
ok(await seen(teacher.getByText('Halaman ini hanya untuk pengelola Khuizzz.')), 'also not for a host who types its address');
await teacher.goto(`${base}/host?kuis=0`);
await button(teacher, 'Buka ruang tunggu').click();
await button(teacher, 'Tutup ruang').waitFor();

const listed = await teacher.context().newPage(); // "Kuis saya" di jendela lain, terbuka selama aksesnya dicabut
await listed.goto(`${base}/host?daftar`);
await seen(title(listed, 'Kuis saya'));

const box = admin.getByRole('alertdialog'), revoke = box.getByRole('button', { name: 'Cabut akses' });
await button(admin, 'Cabut akses Rina Hartati').click();
await admin.route('**/api/admin/hosts/*', (route) => route.abort());
await revoke.click();
ok(await seen(box.getByRole('alert')), 'without a connection, the window says that it failed');
await admin.unroute('**/api/admin/hosts/*');
await box.getByRole('button', { name: 'Batal' }).click();
await button(admin, 'Cabut akses Rina Hartati').click();
ok(await seen(revoke) && (await box.getByRole('alert').count()) === 0, 'and opens again without the old error');
await shot(admin, 'laptop-admin-cabut');
await revoke.click();
ok(await seen(part(admin, 'Ditolak atau dicabut').getByText('Rina Hartati')) && (await box.count()) === 0, 'taking access away asks first');
ok(await focus(admin) === 'status', 'and the keyboard goes to the result, not to the closed window');
await shot(admin, 'laptop-admin-akhir');
await teacher.evaluate(() => localStorage.setItem('kuis:login', '"baru"')); // seperti sesudah masuk lagi di jendela lain
ok(await seen(title(listed, 'Akun ini tidak bisa membuka kuis lagi')), '"Kuis saya" that was still open in another window makes way');
await listed.close();
await teacher.goto(`${base}/host`);
ok(await seen(title(teacher, 'Akun ini tidak bisa membuka kuis lagi')), 'the account cannot host any more');
const back = teacher.getByRole('link', { name: 'Lanjutkan kuis yang berjalan' });
ok(await seen(back), 'but is offered the running game');
await shot(teacher, 'hp-dicabut');
await teacher.goto(`${base}/host?laporan`);
ok(await seen(back), 'also on the address of the reports');
await back.click();
ok(await seen(button(teacher, 'Tutup ruang')), 'and can go on with it');

await accept.click();
ok(await seen(admin.getByText('Permintaan baru tidak diterima lagi.')) && !(await accept.isChecked()), 'the admin closes it again');
await admin.goto(`${base}/host`);
await admin.getByRole('link', { name: 'Admin', exact: true }).click();
ok(await seen(title(admin, 'Admin')), '"Kuis saya" of the admin has a link to the page');

await browser.close();
console.log(problems.length ? `\n${problems.length} masalah:\n${problems.join('\n')}` : '\nSemua lolos');
process.exit(problems.length ? 1 : 0);
