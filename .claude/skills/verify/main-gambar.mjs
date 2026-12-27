#!/usr/bin/env node
// Mencoba gambar di editor soal (K-019b), di aplikasi dan server aslinya dengan login menyala. Skrip ini menyalakan servernya sendiri (perlu Go) seperti
// main-masuk.mjs; gambarnya disimpan di memori server itu. Halamannya harus sudah dibuat: npm run build di web/.
//   PW=<folder playwright-core> node main-gambar.mjs [--out DIR]   (PORT=3120 untuk port lain, MESIN=webkit atau firefox untuk browser lain)
// Yang diperiksa: foto besar diperkecil, tegak, dan tanpa data tersembunyi; PNG tetap PNG dengan latar putih; gambar rumit tetap di bawah batas; berkas yang tidak
// terbaca dan semua kode galat memberi pesan di samping gambarnya tanpa menghapus tulisan; coba lagi, batal, ganti, hapus, dan kembalikan; pindah soal, menghapus soal, dan keluar
// saat gambar masih diunggah; keluar akun di jendela lain; duplikat dan simpan sebagai kuis baru; akun lain yang sedang masuk; server tanpa gambar; HP dan mode gelap; kebijakan keamanan halaman;
// dan alamat gambar yang tidak terkirim ke siapa pun di kuis yang berjalan.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { argumen, chrome } from './chrome.mjs';
if (!process.env.PW) { console.error('Isi PW dengan folder tempat playwright-core dipasang.'); process.exit(2); }
const engine = process.env.MESIN ?? 'chromium';
const playwright = createRequire(resolve(process.env.PW) + '/')('playwright-core');
const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : join(process.env.PW, 'out');
mkdirSync(out, { recursive: true });
const port = process.env.PORT ?? '3119', base = `http://localhost:${port}`;
const problems = [];
let passed = 0;
const is = (name, got, want = true) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  good ? passed++ : problems.push(name);
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function soon(read, want, time = 3000) {
  for (const end = Date.now() + time; ; await sleep(50)) {
    const got = await read();
    if (JSON.stringify(got) === JSON.stringify(want) || Date.now() > end) return got;
  }
}

const server = spawn('go', ['test', '-count=1', '-timeout=10m', '-run=^TestServeLoginForBrowsers$', '.'], {
  cwd: join(dirname(fileURLToPath(import.meta.url)), '../../../server'), env: { ...process.env, KUIS_LOGIN_TEST_PORT: port },
  detached: true, stdio: ['ignore', 'pipe', 'inherit'], // sekelompok, supaya program yang dibuat "go test" ikut dimatikan
});
process.on('exit', () => { try { process.kill(-server.pid); } catch { /* sudah berhenti */ } });
for (const end = Date.now() + 120_000; !(await fetch(`${base}/version`).then((r) => r.ok, () => false)); await sleep(200)) {
  if (server.exitCode !== null || Date.now() > end) { console.error('Server tidak menyala.'); process.exit(1); }
}

const browser = await playwright[engine].launch(engine === 'chromium' ? { executablePath: chrome(), args: argumen } : {});
/** Satu browser milik satu pengajar. */
async function device(email, options) {
  const context = await browser.newContext({ locale: 'id-ID', deviceScaleFactor: 2, ...options });
  await context.route('https://accounts.google.com/**', async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const token = await fetch(`${base}/test/google?${new URLSearchParams({ email, nonce: q.get('nonce') })}`).then((r) => r.text());
    const back = `${q.get('redirect_uri')}#${new URLSearchParams({ id_token: token, state: q.get('state') })}`; // WebKit tidak menerima status 302 di sini
    await route.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(back)})</script>` });
  });
  const page = await context.newPage();
  await page.goto(`${base}/host`);
  await page.getByRole('button', { name: 'Masuk dengan Google' }).click();
  await page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  await page.close();
  return context;
}
const touch = engine === 'firefox' ? {} : { isMobile: true, hasTouch: true };
const laptop = await device('ani@example.com', { viewport: { width: 1280, height: 900 } });
const phone = await device('ani@example.com', { viewport: { width: 360, height: 780 }, ...touch, colorScheme: 'dark' });
const budi = await device('budi@example.com', { viewport: { width: 1280, height: 900 } });

async function send(method, path, data) {
  const res = await laptop.request.fetch(base + path, { method, data, headers: { Origin: base } });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
}
const q = (text, more = {}) => ({ type: 'multiple_choice', text, options: ['Inti sel', 'Dinding sel', 'Vakuola', 'Kloroplas'], correct: 2, explanation: '', ...more });
async function newQuiz(title, questions) {
  const { id } = await send('POST', '/api/quizzes', { title });
  const { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions });
  return id;
}
const stored = async (id) => (await send('GET', `/api/quizzes/${id}/questions`)).questions;

async function screen(id, context = laptop, before = async () => {}) {
  const page = await context.newPage();
  /** answer: menggantikan jawaban server untuk unggahan: "putus", { wait }, atau { status, error }. */
  const t = { page, sent: [], answer: null, expected: false, dialogs: [] };
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !(t.expected && /Failed to load resource|access control checks|Cross-Origin Request|lain\.invalid/.test(m.text())) && problems.push(m.text()));
  page.on('dialog', (d) => { t.dialogs.push(d.type()); void d.accept(); });
  await page.route('**/api/images?*', async (route) => {
    const { answer } = t, request = route.request();
    t.sent.push({ type: request.headers()['content-type'], url: request.url() });
    if (!answer) return route.fallback();
    if (answer === 'putus') return route.abort('internetdisconnected');
    if (answer.wait) { await sleep(answer.wait); return route.fallback().catch(() => {}); }
    return route.fulfill({ status: answer.status, json: { error: answer.error } });
  });
  await before(page);
  t.button = (name) => page.getByRole('button', { name, exact: true });
  t.click = (name) => t.button(name).click();
  t.see = (text, timeout = 8000) => page.getByText(text).first().waitFor({ timeout });
  t.has = (text) => page.getByText(text).first().isVisible();
  t.pick = (...file) => page.locator('input[type=file]').setInputFiles({ name: file[0], mimeType: file[1], buffer: file[2] });
  t.row = (i) => page.locator('ol button').nth(i).click();
  t.focus = () => page.evaluate(() => document.activeElement.id);
  t.saved = () => page.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 });
  t.note = () => page.locator('#q-image-note').innerText().then((x) => x.trim());
  /** Berkas yang benar-benar disimpan server; WebKit tidak memperlihatkan isi unggahannya kepada skrip ini. */
  t.file = async () => { const res = await laptop.request.get(base + (await t.image())[0]); return { type: res.headers()['content-type'], body: await res.body() }; };
  /** Alamat dan ukuran gambar di formulir, sesudah selesai dimuat. */
  t.image = () => page.locator('#q-image > img').evaluateAll(async ([img]) => { if (!img) return null; await img.decode().catch(() => {}); return [new URL(img.src).pathname, img.naturalWidth, img.naturalHeight]; });
  t.size = async () => (await t.image())?.slice(1) ?? null;
  t.shot = (name) => page.screenshot({ path: join(out, `gambar-${name}.png`) });
  await page.goto(`${base}/host?edit=${id}`);
  await page.locator('h1').first().waitFor();
  return t;
}

/** Gambar contoh, dibuat oleh browsernya sendiri. */
const maker = await laptop.newPage();
await maker.goto(`${base}/privasi`);
const draw = async (width, height, type, kind) => Buffer.from(await maker.evaluate(async ([w, h, type, kind]) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), pen = canvas.getContext('2d');
  if (kind === 'noise') {
    const data = pen.createImageData(w, h);
    for (let at = 0; at < data.data.length; at += 65536) crypto.getRandomValues(data.data.subarray(at, at + 65536));
    for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255;
    pen.putImageData(data, 0, 0);
  } else if (kind === 'cell') { // garis hitam tanpa latar
    pen.lineWidth = 8; pen.strokeStyle = '#000'; pen.font = '48px sans-serif';
    pen.strokeRect(80, 60, w - 160, h - 120); pen.strokeRect(110, 90, w - 220, h - 180);
    pen.beginPath(); pen.arc(w / 3, h / 2, h / 6, 0, 7); pen.stroke();
    pen.fillText('P', w / 3 - 16, h / 2 + 16); pen.fillText('Q', w * 0.7, h / 2);
  } else { // separuh kiri merah, kanan biru
    pen.fillStyle = '#c00'; pen.fillRect(0, 0, w / 2, h); pen.fillStyle = '#00c'; pen.fillRect(w / 2, 0, w / 2, h);
  }
  return canvas.toDataURL(type, 0.95).split(',')[1];
}, [width, height, type, kind]), 'base64');
/** Seperti foto HP: disimpan menyamping (orientasi 6), dengan lokasi di data tersembunyinya. */
function asPhoto(jpeg) {
  const tiff = Buffer.concat([Buffer.from('MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0', 'latin1'), Buffer.from('LOKASI-RAHASIA')]);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]), head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(exif.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)]);
}
const photo = asPhoto(await draw(3000, 2000, 'image/jpeg', 'halves')), cell = await draw(1200, 700, 'image/png', 'cell'), noise = await draw(1800, 1800, 'image/png', 'noise');
await maker.close();
const small = ['sel.png', 'image/png', cell];

async function run(name, work) {
  console.log(`-- ${name}`);
  try { await work(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log('FAIL', name, e.message.split('\n').slice(0, 6).join('\n')); }
}

await run('Pasang gambar', async () => {
  const id = await newQuiz('Biologi', [q('Apa ini?'), q('Soal dua')]), t = await screen(id);
  await t.shot('tanpa');
  await t.pick('foto.jpg', 'image/jpeg', photo);
  is('a photo is upright and at most 1600 pixels', await soon(t.size, [1067, 1600]), [1067, 1600]);
  const { type, body } = await t.file();
  // WebKit menulis blok Exif sendiri berisi ukuran gambar; yang tidak boleh ada adalah penanda lokasi (0x8825) dan isi aslinya.
  is('it is a small JPEG without its hidden data', [type, body.length <= 500_000, body.readUInt16BE(0), body.subarray(0, 300).includes(Buffer.from([0x88, 0x25])), body.includes('RAHASIA')], ['image/jpeg', true, 0xffd8, false, false]);
  is('and stands right side up', await t.page.locator('#q-image > img').evaluate((img) => {
    const pen = Object.assign(document.createElement('canvas'), { width: 10, height: 10 }).getContext('2d');
    pen.drawImage(img, 0, 0, 10, 10);
    const at = (y) => { const [r, , b] = pen.getImageData(5, y, 1, 1).data; return r > b ? 'red' : 'blue'; };
    return [at(1), at(8)];
  }), ['red', 'blue']);
  await t.saved();
  const [{ image }] = await stored(id);
  is('it is saved with the quiz', [`/media/${image}`, (await stored(id))[1].image], [(await t.image())[0], undefined]);
  is('and stands in the phone preview', await t.page.locator('[data-preview] img').evaluate((img) => [new URL(img.src).pathname, img.naturalWidth]), [`/media/${image}`, 1067]);

  await t.pick(...small);
  is('replaced by a diagram, which stays a PNG', [await soon(t.size, [1200, 700]), (await t.file()).type], [[1200, 700], 'image/png']);
  is('on white, so it can be read on a dark phone', await t.page.locator('#q-image > img').evaluate((img) => {
    const pen = Object.assign(document.createElement('canvas'), { width: 1200, height: 700 }).getContext('2d');
    pen.drawImage(img, 0, 0);
    return [...pen.getImageData(5, 5, 1, 1).data];
  }), [255, 255, 255, 255]);
  await t.shot('laptop');
  await t.pick('rumit.png', 'image/png', noise);
  await soon(async () => (await t.size())?.[0] !== 1200, true, 10_000);
  const heavy = await t.file();
  is('a picture that hardly gets smaller stays below the limit', [heavy.type, heavy.body.length <= 500_000], ['image/jpeg', true]);
  await t.saved();
  const kept = await t.image();
  await t.page.reload();
  is('after a reload it is there', await soon(t.image, kept), kept);

  await t.click('Hapus gambar');
  is('taken away, the focus is on undo', [await soon(t.focus, 'undo'), await t.image(), await t.page.locator('[data-preview] img').count()], ['undo', null, 0]);
  await t.shot('dihapus');
  await sleep(200);
  await t.saved();
  is('also on the server', 'image' in (await stored(id))[0], false);
  await t.page.keyboard.press('Enter');
  is('undo brings it back', [await soon(t.image, kept), await soon(t.focus, 'q-image')], [kept, 'q-image']);
  await t.click('Hapus gambar');
  await t.pick(...small);
  await soon(t.size, [1200, 700]);
  is('undo does not replace a newer one', [await t.has('hapus gambar yang sekarang dulu'), await t.button('Kembalikan').getAttribute('aria-disabled')], [true, 'true']);
  await t.click('Tutup pemberitahuan');

  await t.click('Hapus soal ini');
  await t.click('Kembalikan');
  is('a deleted question comes back with its image', await soon(t.size, [1200, 700]), [1200, 700]);
  await t.click('Turun, geser soal ini ke bawah');
  await t.page.getByText('Benar atau salah', { exact: true }).click();
  await sleep(200);
  await t.saved();
  const [first, second] = await stored(id);
  is('it stays with its question, also with another type', [first.image, second.type, `/media/${second.image}`], [undefined, 'true_false', (await t.image())[0]]);

  const copied = await send('POST', '/api/quizzes', { title: 'Salinan', from: id });
  is('"Duplikat" takes it along', (await stored(copied.id))[1].image, second.image);
  const { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions: [] });
  t.expected = true;
  await t.page.locator('#q-explanation').fill('Tulisanku');
  await t.see('Kuis ini sudah diubah di jendela lain.', 9000);
  await t.click('Simpan sebagai kuis baru');
  await t.see('Tulisanmu sekarang ada di kuis baru');
  const made = await stored(Number(new URL(t.page.url()).searchParams.get('edit')));
  is('and so does "Simpan sebagai kuis baru"', [made[1].image, made[1].explanation], [second.image, 'Tulisanku']);
  await t.page.close();
});

await run('Yang tidak berhasil', async () => {
  const id = await newQuiz('Galat', [q('Apa ini?'), q('Soal dua')]), t = await screen(id);
  t.expected = true;
  await t.pick('foto.heic', 'image/heic', Buffer.from('\0\0\0\x18ftypheic\0\0\0\0mif1heic', 'latin1'));
  is('a file that the browser cannot read', [(await soon(async () => (await t.note()).slice(0, 26), 'Browser ini tidak bisa mem')), t.sent.length], ['Browser ini tidak bisa mem', 0]);
  await t.shot('tidak-terbaca');
  await t.click('Batal, tanpa gambar baru');
  is('the message can be put away', [await t.note(), await soon(t.focus, 'q-image-pick')], ['', 'q-image-pick']);
  await t.pick(...small);
  await soon(t.size, [1200, 700]);
  const kept = await t.image(), seen = {};
  await t.page.locator('#q-explanation').fill('Tetap ada');
  for (const [status, error] of [[415, 'image_type'], [413, 'image_too_large'], [422, 'image_dimensions'], [409, 'image_limit'], [409, 'image_storage_full'], [501, 'images_off'], [503, 'failed'], [401, 'login_required'], [403, 'not_host'], [403, 'not_teacher'], [418, 'baru']]) {
    t.answer = { status, error };
    await t.pick(...small);
    await soon(async () => (await t.note()) !== '' && await t.button('Batal, tanpa gambar baru').isVisible(), true);
    seen[error] = await t.note();
    if (error === 'login_required') { is('it offers to log in and try again', [await t.page.getByRole('link', { name: 'Masuk di tab baru' }).isVisible(), await t.button('Coba lagi').isVisible()], [true, true]); await t.shot('sesi-habis'); }
    if (error === 'images_off') is('nothing more to choose when images are off', await t.page.locator('#q-image-pick').count(), 0);
    await t.click('Batal, tanpa gambar baru');
  }
  is('every code has its own words, and an unknown one counts as a server problem', [new Set(Object.values(seen)).size, seen.baru === seen.failed, Object.values(seen).every(Boolean)], [10, true, true]);
  is('nothing was lost', [await t.image(), await t.page.locator('#q-explanation').inputValue()], [kept, 'Tetap ada']);

  t.answer = 'putus';
  await t.pick('foto.jpg', 'image/jpeg', photo);
  await t.see('Periksa koneksi internetmu, lalu coba lagi.');
  await t.shot('putus');
  t.answer = null;
  await t.click('Coba lagi');
  is('after a lost connection the same file goes again', [await soon(t.size, [1067, 1600]), await t.note()], [[1067, 1600], '']);

  // Server tidak punya gambarnya lagi.
  let refuse = true;
  await t.page.route('**/api/quizzes/*/questions', (route) => (refuse && route.request().method() === 'PUT' ? route.fulfill({ status: 422, json: { error: 'questions_invalid', issues: [{ question: 1, code: 'image_missing' }] } }) : route.fallback()));
  await t.page.locator('#q-explanation').fill('Berubah');
  await t.see('Gambar soal ini tidak ada lagi di server.', 9000);
  await t.row(1);
  await t.click('Perbaiki soal 1');
  is('an image that is gone is marked, and "Perbaiki" leads to it', [await soon(t.focus, 'q-image'), await t.image()], ['q-image', null]);
  await t.shot('hilang');
  refuse = false;
  await t.pick(...small);
  await soon(t.size, [1200, 700]);
  await sleep(200);
  await t.saved();
  is('with another one it saves again', (await stored(id))[0].explanation, 'Berubah');
  await t.page.close();
});

await run('Selama diunggah', async () => {
  const id = await newQuiz('Lambat', [q('Satu'), q('Dua')]), t = await screen(id);
  t.answer = { wait: 1500 };
  await t.pick(...small);
  await t.see('Mengunggah gambar…');
  is('the page does not say that all is saved', await t.has('Menyimpan…'));
  await t.shot('mengunggah');
  await t.click('Batal, hentikan unggahan gambar');
  is('cancelled', [await soon(t.focus, 'q-image-pick'), await t.page.locator('#status').innerText()], ['q-image-pick', 'Tersimpan']);
  await sleep(1800);
  is('and nothing comes after it', await t.image(), null);
  await t.pick(...small);
  await t.see('Mengunggah gambar…');
  await t.row(1);
  is('another question is not waiting', [await t.has('Mengunggah gambar…'), await t.image()], [false, null]);
  await sleep(2000);
  await t.row(0);
  is('the image went to the question it was for', await soon(t.size, [1200, 700]), [1200, 700]);
  await t.row(1);
  await t.pick(...small);
  await t.see('Mengunggah gambar…');
  await t.click('Hapus soal ini');
  await sleep(2000);
  await t.click('Kembalikan');
  is('also when that was deleted meanwhile', await soon(t.size, [1200, 700]), [1200, 700]);
  await sleep(200);
  await t.saved();
  t.answer = { wait: 6000 };
  await t.pick('foto.jpg', 'image/jpeg', photo);
  await t.see('Mengunggah gambar…');
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.see('Gambar masih diunggah');
  await t.shot('keluar');
  await t.click('Tetap di sini');
  is('leaving asks first', new URL(t.page.url()).searchParams.get('edit'), String(id));
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.click('Keluar saja');
  await t.page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  is('and then goes, without asking twice', t.dialogs, []);
  const before = (await stored(id))[0].image;
  await t.page.goto(`${base}/host?edit=${id}`);
  await t.row(0);
  t.answer = { wait: 1500 };
  await t.pick(...small);
  await t.see('Mengunggah gambar…');
  await t.page.getByRole('link', { name: 'Kuis saya' }).click();
  await t.see('Gambar masih diunggah');
  await t.page.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  const after = (await stored(id))[0].image;
  is('who waits instead leaves by itself, with the new image saved', [typeof after, after !== before], ['string', true]);
  await t.page.close();
});

await run('Akun lain sedang masuk', async () => {
  const id = await newQuiz('Milik Ani', [q('Satu')]), t = await screen(id);
  t.expected = true;
  // Kue sesinya saja yang diganti, seperti jendela yang tidak tahu bahwa akunnya berganti.
  const mine = await laptop.cookies(base);
  await laptop.addCookies(await budi.cookies(base));
  await t.pick(...small);
  await t.see('akun lain sedang masuk di browser ini');
  is('the server refuses the image', await t.image(), null);
  await laptop.addCookies(mine);
  await t.click('Coba lagi');
  is('and takes it from the same teacher', await soon(t.size, [1200, 700]), [1200, 700]);
  await sleep(200);
  await t.saved();

  // Server tanpa penyimpanan gambar, seperti rilis yang belum diatur.
  const off = async (page) => page.route('**/api/quizzes/*/questions', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch(), { images: _, ...rest } = await response.json();
    await route.fulfill({ response, json: rest });
  });
  const o = await screen(id, laptop, off);
  is('without image storage nothing is offered', [await o.page.locator('#q-image-pick').count(), await o.has('Soal ini punya gambar, tetapi'), await o.page.locator('[data-preview] img').count()], [0, true, 0]);
  await o.shot('mati');
  await o.page.locator('#q-explanation').fill('Tetap tersimpan');
  await sleep(200);
  await o.saved();
  is('and saving keeps the image that is there', [(await stored(id))[0].explanation, typeof (await stored(id))[0].image], ['Tetap tersimpan', 'string']);
  await o.click('Hapus gambar');
  await o.click('Tutup pemberitahuan');
  is('a question without one shows no field', await o.page.locator('#q-image').count(), 0);
  await o.page.close();
  await t.page.close();
});

await run('Keluar di jendela lain', async () => {
  const id = await newQuiz('Ditinggal', [q('Satu'), q('Dua')]), t = await screen(id), door = await laptop.newPage();
  t.expected = true;
  await t.pick(...small);
  await soon(t.size, [1200, 700]);
  await sleep(200);
  await t.saved();
  const kept = await t.image(), seen = () => t.page.evaluate(() => ['#q-image > img', '#q-image-pick', '[data-preview] img', '#q-image-note'].filter((s) => document.querySelector(s)?.checkVisibility({ visibilityProperty: true })));
  const out = async () => {
    await door.goto(`${base}/host`);
    await door.getByRole('button', { name: 'Keluar', exact: true }).click();
    await door.getByRole('button', { name: 'Masuk dengan Google' }).waitFor();
  };
  const enter = async () => {
    await door.getByRole('button', { name: 'Masuk dengan Google' }).click();
    await door.getByRole('heading', { name: 'Kuis saya' }).waitFor();
    await t.page.locator('#q-image-pick').waitFor();
  };
  // Server menerima gambarnya sebelum guru keluar; jawabannya baru datang sesudahnya.
  await t.page.evaluate(() => {
    const real = window.fetch, held = new Promise((r) => { window.release = r; });
    window.fetch = async (...a) => { const answer = await real(...a); if (String(a[0]).includes('/api/images')) { window.arrived = true; await held; } return answer; };
  });
  await t.pick('foto.jpg', 'image/jpeg', photo);
  await t.page.waitForFunction(() => window.arrived);
  await out();
  is('the image, its buttons, and the preview are hidden', await soon(seen, []), []);
  await t.shot('keluar-di-jendela-lain');
  await t.page.evaluate(() => window.release());
  await sleep(500);
  is('also when the new image arrives behind it', await seen(), []);
  await enter();
  is('the same teacher finds the new image', await soon(t.size, [1067, 1600]), [1067, 1600]);
  await sleep(200);
  await t.saved();
  is('and it is saved', (await stored(id))[0].image !== kept[0].slice(7) && `/media/${(await stored(id))[0].image}` === (await t.image())[0]);

  // Kali ini server baru menerimanya sesudah guru keluar.
  t.answer = { wait: 2500 };
  await t.pick(...small);
  await t.see('Mengunggah gambar…');
  await out();
  await sleep(3000);
  is('a refusal stays hidden too', await seen(), []);
  await enter();
  await t.see('sesi masukmu sudah berakhir');
  is('the image from before is still there', await t.size(), [1067, 1600]);
  t.answer = null;
  await t.click('Coba lagi');
  is('and the refused one goes again', await soon(t.size, [1200, 700]), [1200, 700]);
  await sleep(200);
  await t.saved();

  // Pengajar lain masuk sementara gambarnya masih diunggah.
  t.answer = { wait: 2500 };
  await t.pick('foto.jpg', 'image/jpeg', photo);
  await t.see('Mengunggah gambar…');
  const last = (await stored(id))[0].image;
  await out();
  const mine = await laptop.cookies(base);
  await laptop.addCookies(await budi.cookies(base));
  await door.evaluate(() => localStorage.setItem('kuis:login', `"${Math.random()}"`)); // yang ditulis halaman masuk
  await soon(() => t.page.locator('#q-image').count(), 0);
  await sleep(3000);
  is('the next teacher sees nothing of it', [await t.page.locator('#q-image').count(), await t.page.getByText('Satu').count()], [0, 0]);
  await t.page.close();
  await laptop.clearCookies();
  await laptop.addCookies(mine);
  await door.goto(`${base}/host`);
  await door.getByRole('button', { name: 'Masuk dengan Google' }).click();
  await door.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  await door.close();
  is('and the question keeps the image it had', (await stored(id))[0].image, last);
});

await run('HP, mode gelap', async () => {
  const id = await newQuiz('Biologi di HP', [q('Bagian mana yang hanya ada di sel tumbuhan?')]), t = await screen(id, phone);
  await t.row(0);
  await t.pick(...small);
  await soon(t.size, [1200, 700]);
  await t.shot('hp');
  const box = () => t.page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, ...[...document.querySelectorAll('#q-image button')].map((b) => b.getBoundingClientRect().height >= 44)]);
  is('no sideways scrolling, and buttons for fingers', await box(), [true, true, true]);
  await t.click('Lihat di HP');
  const image = t.page.getByRole('dialog').locator('img');
  is('the preview shows it, within the screen', await image.evaluate((img) => { const r = img.getBoundingClientRect(); return img.naturalWidth === 1200 && r.left >= 0 && r.right <= innerWidth && r.height > 100; }));
  await t.shot('hp-pratinjau');
  await t.click('Tutup');
  t.expected = true;
  t.answer = { status: 403, error: 'other_account' };
  await t.pick(...small);
  await t.see('akun lain sedang masuk');
  await t.shot('hp-galat');
  is('the longest message fits too', (await box())[0]);
  await sleep(200);
  await t.saved();
  await t.page.close();
});

await run('Kuis yang berjalan dan kebijakan keamanan', async () => {
  const id = await newQuiz('Main', [q('Satu'), q('Dua')]), t = await screen(id);
  for (const i of [0, 1]) { await t.row(i); await t.pick(...small); await soon(t.size, [1200, 700]); }
  await sleep(200);
  await t.saved();
  const keys = (await stored(id)).map(({ image }) => image), heard = [];
  const listen = (page) => page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => heard.push(String(payload))));
  t.expected = true;
  await t.page.route('https://kuis-media.mctm.web.id/**', (route) => route.fulfill({ contentType: 'image/png', body: cell })); // tidak benar-benar diminta
  const allowed = await t.page.evaluate(async () => {
    const refused = [];
    document.addEventListener('securitypolicyviolation', (e) => refused.push(e.blockedURI));
    for (const host of ['https://kuis-media.mctm.web.id', 'https://lain.invalid']) await new Promise((done) => { const img = new Image(); img.onload = img.onerror = done; img.src = `${host}/tidak-ada.png`; });
    await new Promise((r) => setTimeout(r, 200));
    return refused.map((uri) => new URL(uri).host);
  });
  is('images may come from the address of the release only', allowed, ['lain.invalid']);
  await t.page.close();
  const teacher = await laptop.newPage();
  listen(teacher);
  await teacher.goto(`${base}/host?kuis=${id}`);
  await teacher.getByRole('button', { name: 'Buka ruang tunggu' }).click();
  await teacher.getByRole('button', { name: 'Tutup ruang' }).waitFor();
  const { code } = JSON.parse(heard.find((x) => x.includes('"code"')));
  const player = await (await browser.newContext({ locale: 'id-ID' })).newPage();
  listen(player);
  await player.goto(`${base}/?k=${code}`);
  await player.getByLabel('Kode').fill(code);
  await player.getByLabel('Nama panggilan').fill('Rani');
  await player.getByRole('button', { name: 'Masuk', exact: true }).click();
  await teacher.getByText('Rani').first().waitFor();
  await teacher.getByRole('button', { name: 'Mulai', exact: true }).click();
  await teacher.getByRole('button', { name: /pemanasan/i }).first().click();
  await player.getByText('Satu').first().waitFor();
  is('the game runs, and nobody gets the address of an image', [heard.some((x) => x.includes('Dinding sel')), heard.some((x) => keys.some((key) => x.includes(key)) || x.includes('/media/'))], [true, false]);
});

await browser.close();
console.log(passed, 'ok');
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD');
process.exit(problems.length ? 1 : 0);
