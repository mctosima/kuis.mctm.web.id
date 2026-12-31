#!/usr/bin/env node
// Memainkan kuis bergambar di layar kelas dan HP. Server harus sudah menyala tanpa database, sehingga gambarnya disimpan di memori.
//   PW=<folder playwright-core> node main-gambar.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: gambar tampil di proyektor, HP, diskusi, dan rekap; HP tidak pernah menerima alamat gambar soal berikutnya, sedangkan laptop guru memuatnya lebih awal; memperbesar dengan
// ketukan dan dua jari tanpa ikut menjawab; gambar yang gagal dimuat dicoba lagi dan tidak menghalangi jawaban; dan soal yang hanya tampil di layar kelas.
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
const WAIT = 10_000;
const problems = [], ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) problems.push(m); };
const soon = async (test) => { for (let i = 0; i < 60; i++) { if (await test()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const shot = async (p, name) => { await p.waitForTimeout(300); await p.screenshot({ path: join(out, `gambar-${name}.png`) }); };

const watch = (page, who) => {
  page.asked = []; page.told = [];
  page.on('request', (r) => r.url().includes('/media/') && page.asked.push(r.url().split('/').at(-1)));
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !(page.broken && /Failed to load resource/.test(m.text())) && problems.push(`${who}: ${m.text()}`));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => { const s = JSON.parse(payload); if (s.type === 'state') page.told.push([s.phase, payload]); }));
};
const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2, locale: 'id-ID' });
const send = async (method, path, data) => {
  const res = await hostCtx.request.fetch(base + path, { method, data });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
};
hostCtx.setDefaultTimeout(WAIT);
const host = await hostCtx.newPage(); watch(host, 'host');
await host.goto(base + '/host');
/** Pemandangan (JPEG lebar), atau segitiga dengan latar tembus pandang (PNG tegak). */
const draw = (kind, w, h) => host.evaluate(async ([kind, w, h]) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), p = c.getContext('2d');
  if (kind === 'foto') {
    [['#8fc1e3', 0], ['#7b6d8d', 0.5], ['#8a4b2f', 0.65], ['#d9a066', 0.82]].forEach(([color, y], i) => {
      p.fillStyle = color; p.beginPath(); p.moveTo(0, h);
      for (let x = 0; x <= w; x += 8) p.lineTo(x, i ? h * (y + 0.06 * Math.sin(x / (w / (7 * i))) + 0.03 * Math.sin(x / 31)) : 0);
      p.lineTo(w, h); p.fill();
    });
  } else {
    p.lineWidth = 10; p.strokeStyle = p.fillStyle = '#123'; p.font = '60px sans-serif';
    p.beginPath(); p.moveTo(w * 0.15, h * 0.1); p.lineTo(w * 0.15, h * 0.85); p.lineTo(w * 0.8, h * 0.85); p.closePath(); p.stroke();
    p.fillText('3', w * 0.04, h * 0.5); p.fillText('4', w * 0.45, h * 0.95); p.fillText('c', w * 0.55, h * 0.45);
  }
  return c.toDataURL(kind === 'foto' ? 'image/jpeg' : 'image/png', 0.8).split(',')[1];
}, [kind, w, h]);
const upload = async (owner, body, type) => {
  const res = await hostCtx.request.post(`${base}/api/images?host=${owner}`, { data: Buffer.from(body, 'base64'), headers: { 'Content-Type': type } });
  if (res.status() !== 201) throw new Error(`upload: ${res.status()} ${await res.text()}`);
  return (await res.json()).key;
};
const made = [], q = (text, image, options, correct) => ({ type: 'multiple_choice', text, options, correct, explanation: '', ...(image && { image }) });
async function newQuiz(title, questions, values = {}) {
  const { id } = await send('POST', '/api/quizzes', { title, settings: { 'warmup.enabled': false, ...values } });
  made.push(id);
  const { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions });
  return id;
}
async function open(quiz) {
  await host.goto(`${base}/host?kuis=${quiz}`);
  await host.getByRole('button', { name: 'Buka ruang tunggu' }).click();
  return (await host.locator('p.text-8xl').innerText()).replace(/\D/g, '');
}
async function phone(code, name, { dark, before } = {}) {
  const c = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID', colorScheme: dark ? 'dark' : 'light' });
  c.setDefaultTimeout(WAIT);
  const p = await c.newPage(); watch(p, name);
  await before?.(p);
  await p.addInitScript(() => { const W = WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); window.__socket = this; } }; });
  await p.goto(`${base}/?kode=${code}`);
  await p.getByLabel('Nama panggilan').fill(name);
  await p.getByRole('button', { name: 'Masuk' }).click();
  await p.getByText(`Halo, ${name}`).waitFor();
  return p;
}
const main = (name) => host.getByRole('button', { name: new RegExp(`^${name}`) }).click();
const picture = (p) => p.getByRole('button', { name: 'Perbesar gambar soal' });
const viewer = (p) => p.getByRole('dialog', { name: 'Gambar soal' });
const shown = (p, key) => soon(() => p.locator(`img[src$="${key}"]`).first().evaluate((e) => e.complete && e.naturalWidth > 0).catch(() => false));
const width = (p) => viewer(p).locator('img').evaluate((e) => e.getBoundingClientRect().width);
const answer = async (p, i) => { await p.locator('main ul button').nth(i).tap(); await p.getByText('Seberapa yakin?').waitFor(); await p.locator('main ul button').first().tap(); };
/** Dengan gambar, judul, pilihan, dan gambarnya harus muat di layar kelas tanpa menggulir. */
const fits = (what) => host.evaluate(() => {
  const bar = document.querySelector('nav').getBoundingClientRect().top;
  return [...document.querySelectorAll('main :is(h1, h2, li, img)')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > bar || r.right > innerWidth || r.top < 0; }).map((e) => e.tagName);
}).then((bad) => ok(bad.length === 0, `the class screen fits: ${what}${bad.length ? ` (${bad})` : ''}`));

const owner = (await send('GET', `/api/quizzes/${await newQuiz('Kosong', [])}/questions`)).host;
const one = await upload(owner, await draw('foto', 1600, 1000), 'image/jpeg'), two = await upload(owner, await draw('segitiga', 600, 900), 'image/png');
const quiz = await newQuiz('Kuis bergambar', [
  q('Bentang alam apa yang terlihat di foto ini?', one, ['Gurun berbatu', 'Hutan hujan', 'Padang rumput', 'Pantai'], 1),
  q('Berapa panjang sisi c?', two, ['5', '6', '7', '12'], 1),
  q('Tanpa gambar', '', ['Ya', 'Tidak'], 1),
]);

{ // Satu permainan penuh.
  const code = await open(quiz), rani = await phone(code, 'Rani'), bima = await phone(code, 'Bima', { dark: true });
  let refuse = 2, dead = false; // dua kali gagal lalu berhasil
  const sari = await phone(code, 'Sari', { before: (p) => { p.broken = true; return p.route('**/media/**', (r) => (dead || refuse-- > 0 ? r.abort() : r.continue())); } });
  ok(await soon(() => host.asked.includes(one)), "the teacher's laptop loads the first image in the waiting room");
  await rani.waitForTimeout(300);
  ok([rani, bima, sari].every((p) => p.asked.length === 0 && !p.told.some(([, s]) => s.includes('/media/'))), 'phones know no image in the waiting room');
  await main('Mulai');
  ok(await shown(rani, one) && await shown(host, one), 'the image is on the phone and on the class screen');
  await shot(host, 'proyektor-soal'); await fits('question'); await shot(rani, 'hp-soal');
  ok(await soon(() => host.asked.includes(two)), "the teacher's laptop loads the next image early");
  ok([rani, bima, sari].every((p) => !p.told.some(([, s]) => s.includes(two) || s.includes('next_image'))), 'phones are not told about the next image');
  ok(await shown(sari, one), 'an image that failed twice loads by itself');

  await picture(rani).tap(); await viewer(rani).waitFor();
  ok(await soon(async () => (await width(rani)) >= 358), 'a tap shows it as wide as the screen');
  ok(await viewer(rani).getByRole('timer').isVisible(), 'with the clock');
  await shot(rani, 'hp-diperbesar');
  const small = await width(rani);
  await viewer(rani).locator('img').tap({ position: { x: 40, y: 40 } });
  ok(await soon(async () => (await width(rani)) > 2 * small), 'another tap enlarges it');
  const spot = await viewer(rani).locator('img').evaluate((e) => { const r = e.getBoundingClientRect(); return r.x; });
  ok(spot > -120, `at the place of the tap (${Math.round(spot)})`);
  await viewer(rani).locator('img').tap(); await soon(async () => (await width(rani)) === small);
  const cdp = await rani.context().newCDPSession(rani), fingers = (d) => [{ x: 180 - d, y: 400, id: 0 }, { x: 180 + d, y: 400, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(30) });
  for (let d = 35; d <= 90; d += 5) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(d) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const pinched = await width(rani);
  ok(pinched > 2.5 * small && pinched < 3.2 * small && (await rani.evaluate(() => visualViewport.scale)) === 1, `two fingers enlarge the image, not the page (${(pinched / small).toFixed(1)}x)`);
  await shot(rani, 'hp-dua-jari');
  await rani.keyboard.press('Escape'); await viewer(rani).waitFor({ state: 'detached' });
  ok(!rani.told.at(-1)[1].includes('"option"'), 'looking at the image answers nothing');
  await picture(rani).tap(); await viewer(rani).getByRole('button', { name: 'Tutup' }).tap(); await viewer(rani).waitFor({ state: 'detached' });

  await shot(bima, 'hp-gelap');
  await answer(rani, 0); await answer(sari, 0);
  await picture(bima).tap(); await viewer(bima).waitFor();
  await main('Tutup soal');
  await bima.getByText('Waktu menjawab selesai').waitFor();
  ok((await viewer(bima).count()) === 0, 'the enlarged image closes with the question');
  await main('Diskusikan');
  ok(await shown(rani, one), 'the image is there in the discussion'); await shot(host, 'proyektor-diskusi'); await fits('discussion'); await shot(rani, 'hp-diskusi');
  await picture(rani).tap(); await viewer(rani).waitFor();
  // Ketukan untuk gambar besar yang tiba tepat saat gurunya memulai jawab ulang.
  await rani.evaluate(() => new MutationObserver((_, o) => {
    const option = document.querySelector('main ul button');
    if (option && !document.querySelector('dialog')) { o.disconnect(); option.click(); window.__early = true; }
  }).observe(document.body, { childList: true, subtree: true }));
  await main('Jawab ulang'); await viewer(rani).waitFor({ state: 'detached' });
  await rani.waitForTimeout(700); // lebih lama dari jedanya
  const early = await rani.getByText('Seberapa yakin?').isVisible();
  ok((await rani.evaluate(() => window.__early)) && !early, 'a tap meant for the enlarged image does not answer when the revote starts');
  if (early) await rani.getByRole('button', { name: 'Ganti jawaban' }).tap();
  ok(await shown(rani, one), 'the image is there in the revote');
  await rani.locator('main ul button').nth(1).tap(); ok(await soon(() => rani.getByText('Seberapa yakin?').isVisible()), 'a later tap answers');
  await main('Tutup soal'); await main('Tampilkan hasil');
  await host.getByText('Papan peringkat').first().waitFor(); await shot(host, 'proyektor-hasil'); await fits('result');
  dead = true;
  await main('Lanjut');
  ok(await shown(host, two) && await shown(bima, two), 'the second image'); await shot(host, 'proyektor-gambar-tegak'); await fits('a tall image');
  await shot(bima, 'hp-gelap-tembus-pandang');
  const again = sari.getByRole('button', { name: 'Gambar belum termuat' });
  await again.waitFor({ timeout: 20_000 }); await shot(sari, 'hp-gagal');
  dead = false; await again.tap(); ok(await shown(sari, two), 'after too many failures, a tap tries again');
  for (const p of [rani, bima, sari]) await answer(p, 0);
  await main('Tampilkan hasil'); await main('Lanjut');
  await rani.getByText('Tanpa gambar').waitFor();
  ok(await soon(async () => (await rani.locator('img').count()) + (await host.locator('main img').count()) === 0), 'a question without an image shows none');
  await main('Tutup soal'); await main('Tampilkan hasil'); await main('Lihat hasil akhir');
  await rani.getByText('Semua jawaban').or(rani.getByRole('heading', { name: 'Rani' })).first().waitFor();
  ok((await picture(rani).count()) >= 2, 'the recap has both images');
  await picture(rani).last().scrollIntoViewIfNeeded(); ok(await shown(rani, two), 'and loads them'); await shot(rani, 'hp-rekap');
  await picture(rani).last().tap(); await viewer(rani).waitFor(); ok((await viewer(rani).getByRole('timer').count()) === 0, 'enlarged in the recap, without a clock');
}
{ // Soal hanya di layar kelas.
  const id = await newQuiz('Hanya di layar kelas', [q('Foto apa ini?', one, ['Gurun', 'Hutan'], 1)], { question_on_phone: false, 'reveal.correct_answer': 'at_end' });
  const code = await open(id), rani = await phone(code, 'Rani');
  await main('Mulai'); await rani.getByText('Pilih huruf sesuai layar kelas').waitFor();
  ok(await shown(host, one), 'only on the class screen');
  await answer(rani, 0); await host.waitForTimeout(500);
  ok(rani.asked.length === 0 && !rani.told.some(([, s]) => s.includes('/media/')), 'the phone is not told about it');
  await main('Tampilkan hasil');
  await main('Lihat hasil akhir'); await host.getByText('Kunci jawaban').scrollIntoViewIfNeeded();
  ok(await shown(host, one), 'the answer key has the image'); await shot(host, 'proyektor-kunci');
}
for (const [what, options] of [['4 options of 30 characters', 4], ['6 options', 6]]) { // Pilihan lebih banyak atau lebih panjang, di soal, diskusi, dan hasil.
  const texts = ['Letusan gunung api yang besar', 'Angin gurun pembawa pasir laut', 'Gletser yang bergerak ke utara', 'Sungai yang memotong bebatuan', 'Erosi air hujan', 'Lipatan kerak bumi'].slice(0, options);
  const code = await open(await newQuiz(what, [q('Bentang alam apa yang terlihat di foto ini?', one, options > 4 ? texts.map((s) => s.slice(0, 20)) : texts, 1)])), rani = await phone(code, 'Rani');
  await main('Mulai'); await shown(host, one); await fits(`${what}, question`);
  if (options > 4) {
    await picture(rani).tap(); await viewer(rani).waitFor(); await rani.context().setOffline(true);
    // Sambungan yang sudah terbuka tidak ikut putus saat offline, jadi HP memutuskannya sendiri.
    await rani.evaluate(() => window.__socket.close());
    ok(await soon(() => viewer(rani).getByText('Koneksi terputus').isVisible()), 'a lost connection shows above the enlarged image');
    await rani.context().setOffline(false);
    ok(await soon(async () => !(await rani.getByText('Koneksi terputus').first().isVisible())), 'and goes away afterwards');
  }
  await main('Tutup soal'); await main('Diskusikan'); await host.waitForTimeout(300); await fits(`${what}, discussion`); await shot(host, `proyektor-${options}-diskusi`);
  await main('Jawab ulang'); await main('Tutup soal'); await main('Tampilkan hasil'); await host.waitForTimeout(300); await fits(`${what}, result`); await shot(host, `proyektor-${options}-hasil`);
}
for (const id of made) await send('DELETE', `/api/quizzes/${id}`);
await browser.close();
console.log(problems.length ? `\n${problems.length} problems:\n${problems.join('\n')}` : '\nAll good.');
process.exit(problems.length ? 1 : 0);
