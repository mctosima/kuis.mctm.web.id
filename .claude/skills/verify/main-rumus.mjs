#!/usr/bin/env node
// Memainkan satu kuis berisi rumus dan kode di layar kelas dan HP 360 px, lalu memeriksanya di editor. Server harus sudah menyala.
//   PW=<folder playwright-core> node main-rumus.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: KaTeX dan Shiki dimuat sejak ruang tunggu dan hanya bila dipakai, harga dalam dolar tetap teks, rumus rusak tampil apa adanya, tidak ada yang
// lebih lebar dari layar, rumus panjang bisa digeser dan tetap bisa dipilih, kontras warna kode, berkas yang gagal dimuat atau terlambat, pratinjau dan
// peringatan di editor, nomor persamaan yang tidak menimpa rumusnya, tanda baca yang panjang, rumus yang pas lagi saat judul mengecil, rumus yang ikut ukuran layar kelas, perintah buatan sendiri yang ditolak, soal pemanasan di halaman pengaturan, rekap kuis yang sangat panjang, dan jawaban benar tidak terkirim sebelum dibuka.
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
const problems = [], ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) problems.push(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LONG = 'Pneumonoultramikroskopiksilikovulkanokoniosispneumonoultramikroskopik';
const WIDE = '\\int_{0}^{\\infty}\\frac{x^{3}\\,e^{-x^{2}}\\sqrt{1+x^{2}}\\,\\ln(1+x)\\,\\sin(2x)\\,\\cos(3x)\\,\\arctan(x)}{(1+x^{2})(4+x^{2})(9+x^{2})}\\,dx';
const q = (text, options, correct, explanation = '') => ({ type: 'multiple_choice', text, options, correct, explanation });
const questions = [
  q('Jika $f(x) = \\frac{x^2 + 1}{x}$ untuk $x > 0$, berapa nilai minimum $f(x)$?', ['$1$', '$\\sqrt{2}$', '$2$', '$\\frac{5}{2}$'], 3,
    'Turunannya nol di $x = 1$:\n$$f\'(x) = 1 - \\frac{1}{x^2} = 0$$\nJadi nilai minimumnya $f(1) = 2$.'),
  q('Apa yang dicetak program ini?\n```python\ndef hitung(n):\n    total = 0  # mulai dari nol\n    for i in range(1, n + 1):\n        if i % 2 == 0:\n            total += i\n    return f"Hasil: {total}"\n\nprint(hitung(6))\n```',
    ['`Hasil: 12`', '`Hasil: 21`', '`Hasil: {total}`', '`12`'], 1, 'Yang dijumlahkan hanya bilangan genap: $2 + 4 + 6 = 12$.'),
  q(`Harga $5 dan $10, rumus rusak $\\frac{1$, lalu $$${WIDE}$$ dan kata ${LONG}`,
    [`$$${WIDE}$$`, LONG, `Isi \`${'kode_yang_sangat_panjang_'.repeat(3)}\` $\\frac{\\text{pembilang yang sangat panjang sekali di sini}}{2}$`, 'Uang US$5 atau $\\tidakada$'], 2,
    `\`\`\`javascript\nconst hasil = daftar.filter((nilai) => nilai % 2 === 0).map((nilai) => nilai * nilai).reduce((a, b) => a + b, 0);\n\`\`\`\n${LONG}`),
];

const watch = (page, who) => {
  page.lazy = [];
  page.on('request', (r) => /\/assets\/(?:(?:katex|code|python|javascript)-|KaTeX_)/.test(r.url()) && page.lazy.push(r.url().split('/').at(-1)));
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !(page.blocked && /Failed to load resource/.test(m.text())) && problems.push(`${who}: ${m.text()}`));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    const s = JSON.parse(payload);
    if (s.type !== 'state' || ['result', 'finished'].includes(s.phase)) return;
    page.checked = (page.checked ?? 0) + 1;
    if (s.reveal || s.host?.key || s.me?.right != null || /Turunannya|Yang dijumlahkan|const hasil/.test(payload)) problems.push(`${who}: answer visible in ${s.phase}`);
    if (s.phase === 'lobby' && Object.keys(s).some((k) => !['type', 'code', 'title', 'uses', 'phase', 'phase_id', 'warmup', 'number', 'total', 'round', 'remaining_ms', 'me', 'host'].includes(k))) problems.push(`${who}: the lobby tells more: ${Object.keys(s)}`);
  }));
};
const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'id-ID' });
const api = hostCtx.request;
async function send(method, path, data) {
  const res = await api.fetch(base + path, { method, data });
  if (!res.ok()) throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
  return res.json();
}
const made = [];
async function newQuiz(title, list) {
  const { id } = await send('POST', '/api/quizzes', { title });
  made.push(id);
  const { revision } = await send('GET', `/api/quizzes/${id}/questions`);
  await send('PUT', `/api/quizzes/${id}/questions`, { revision, questions: list });
  return id;
}
const shot = async (p, name, more) => { await p.waitForTimeout(350); await p.screenshot({ path: join(out, `rumus-${name}.png`), ...more }); };
async function phone(code, name, { dark, before } = {}) {
  const c = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID', colorScheme: dark ? 'dark' : 'light' });
  const p = await c.newPage(); watch(p, name);
  await before?.(p);
  await p.goto(`${base}/?kode=${code}`);
  await p.getByLabel('Nama panggilan').fill(name);
  await p.getByRole('button', { name: 'Masuk' }).click();
  await p.getByText(`Halo, ${name}`).waitFor();
  return p;
}
async function open(quiz) {
  const host = await hostCtx.newPage(); watch(host, 'host');
  await host.goto(`${base}/host?kuis=${quiz}`);
  await host.getByRole('button', { name: 'Buka ruang tunggu' }).click();
  const code = (await host.locator('p.text-8xl').innerText()).replace(/\D/g, '');
  return { host, code, main: (name) => host.getByRole('button', { name: new RegExp(`^${name}`) }).click() };
}
/** Yang keluar dari layar, dan kotak bergeser yang ujungnya tidak terjangkau. */
const tooWide = (page) => page.evaluate(() => {
  // Bukan innerWidth: di HP angka itu ikut melebar bersama isinya.
  const found = [], right = document.documentElement.clientWidth + 1;
  if (document.scrollingElement.scrollWidth > right) found.push(`page ${document.scrollingElement.scrollWidth}`);
  for (const e of document.querySelectorAll('main li, main button, main h1, main p, .rich-fit')) {
    const box = e.getBoundingClientRect();
    if (box.width && (box.right > right || box.left < -1)) found.push(`${e.tagName} ${e.className} ${Math.round(box.left)}..${Math.round(box.right)}`);
  }
  for (const e of document.querySelectorAll('.rich-fit')) {
    const inside = e.querySelector('code') ?? e.querySelector('.katex-html');
    e.scrollLeft = 1e6;
    if (inside.getBoundingClientRect().right > e.getBoundingClientRect().right + 2) found.push(`cut off: ${e.textContent.slice(0, 40)}`);
    e.scrollLeft = 0;
  }
  return found;
});
/** Kontras terkecil dari semua teks di dalam pemilih ini, dengan latar yang bertumpuk. */
const contrast = (page, selector) => page.evaluate((selector) => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const light = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const paint = (colors) => { ctx.clearRect(0, 0, 1, 1); for (const c of colors) { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); } return light(ctx.getImageData(0, 0, 1, 1).data); };
  return Math.min(...[...document.querySelectorAll(selector)].map((e) => {
    const behind = [];
    for (let up = e; up; up = up.parentElement) behind.unshift(getComputedStyle(up).backgroundColor);
    const a = paint(behind), b = paint([...behind, getComputedStyle(e).color]);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }));
}, selector);
const pick = (p, i) => p.locator('main ul button').nth(i).click();
const sure = async (p, i = 1) => { await p.getByText('Seberapa yakin?').waitFor(); await p.locator('main ul button').nth(i).click(); };
const answer = async (p, i) => { await pick(p, i); await sure(p); };

try {
  // Kuis tanpa rumus dan kode, dengan harga: tidak ada yang diunduh.
  {
    const quiz = await newQuiz('Tanpa rumus', [q('Harga $5 dan $10, isi `x`?', ['$5', '$10', LONG], 1, 'Karena $5 lebih murah.')]);
    const { host, code, main } = await open(quiz);
    const p = await phone(code, 'Ani');
    await main('Mulai'); await host.getByRole('button', { name: 'Lewati pemanasan' }).click();
    await p.getByText('Harga $5 dan $10').waitFor();
    ok((await tooWide(p)).length === 0, 'K-081: a very long word stays inside its answer tile');
    await shot(p, 'hp-kata-panjang');
    await answer(p, 0);
    await main('Tampilkan hasil'); await p.getByText('Karena $5 lebih murah.').waitFor();
    await main('Lihat hasil akhir'); await p.getByText('Kuis selesai').waitFor();
    await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click(); await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
    const editor = await hostCtx.newPage(); watch(editor, 'editor');
    await editor.goto(`${base}/host?edit=${quiz}`); await editor.locator('#q-text').waitFor(); await sleep(500);
    ok([host, p, editor].every((page) => page.lazy.length === 0), `a quiz without math or code loads neither: ${[host, p, editor].map((x) => x.lazy)}`);
    await editor.close(); await p.context().close(); await host.close();
  }

  const quiz = await newQuiz('Rumus dan kode', questions);
  const { host, code, main } = await open(quiz);
  const [ani, gelap] = [await phone(code, 'Ani'), await phone(code, 'Gelap', { dark: true })];
  // Tanpa berkas rumus dan kode, seperti saat koneksi buruk atau sesudah rilis baru.
  const putus = await phone(code, 'Putus', { before: (p) => { p.blocked = true; return p.route(/\/assets\/(katex|code)-/, (r) => r.abort()); } });
  // Berkas rumus baru sampai saat soal sudah terbuka.
  let release; const held = new Promise((r) => { release = r; });
  const lambat = await phone(code, 'Lambat', { before: (p) => p.route(/\/assets\/katex-/, async (r) => { await held; await r.continue(); }) });
  await sleep(1500);
  const inLobby = [...ani.lazy];
  ok(inLobby.some((f) => f.startsWith('katex-')) && inLobby.some((f) => f.startsWith('code-')) && inLobby.some((f) => f.startsWith('KaTeX_Main')), `math and code are loaded in the waiting room: ${inLobby}`);

  await main('Mulai'); await host.getByRole('button', { name: 'Lewati pemanasan' }).click();
  await ani.locator('h1 .katex').first().waitFor();
  ok(ani.lazy.filter((f) => f.startsWith('katex-')).length === 1, 'and not again when the question opens');
  ok((await ani.locator('main ul .katex').count()) === 4, 'every option shows its formula');
  ok((await ani.locator('h1 math').count()) === 3, 'with MathML for screen readers');
  for (const [p, name] of [[ani, 'terang'], [gelap, 'gelap']]) { ok((await tooWide(p)).length === 0, `formulas fit on a phone (${name})`); await shot(p, `hp-soal-${name}`); }
  await shot(host, 'layar-soal');
  ok((await tooWide(host)).length === 0, 'and on the projector');
  ok((await putus.locator('h1').innerText()).includes('$f(x) = \\frac{x^2 + 1}{x}$'), 'without the file the source is shown');
  await shot(putus, 'hp-putus');
  // Rumus muncul: ketukan yang sudah di jalan tidak memilih jawaban lain.
  await lambat.evaluate(() => {
    new MutationObserver((_, me) => {
      if (!document.querySelector('main ul .katex')) return;
      me.disconnect();
      document.querySelectorAll('main ul button')[1].click();
    }).observe(document.body, { childList: true, subtree: true });
  });
  release();
  await lambat.locator('main ul .katex').first().waitFor(); await sleep(100);
  ok((await lambat.getByText('Seberapa yakin?').count()) === 0, 'a tap at the moment the answers move chooses nothing');
  await sleep(700);
  await answer(lambat, 2); await answer(ani, 2); await answer(putus, 2);
  await putus.getByText('Jawaban terkunci').waitFor(); ok(true, 'the question can be answered without the file');
  await answer(gelap, 0); // the last answer closes the question
  await main('Tampilkan hasil');
  await ani.getByText('Jadi nilai minimumnya').waitFor();
  await shot(ani, 'hp-hasil-terang', { fullPage: true }); await shot(gelap, 'hp-hasil-gelap', { fullPage: true }); await shot(host, 'layar-hasil');
  ok((await ani.locator('.katex-display').count()) === 1 && (await tooWide(ani)).length === 0 && (await tooWide(host)).length === 0, 'the explanation shows its formula on its own line');

  await main('Lanjut');
  await ani.locator('h1 code span[style]').first().waitFor();
  ok((await ani.locator('h1 code').innerText()).includes('\n    total = 0  # mulai dari nol\n    for i'), 'code keeps its lines and indentation');
  for (const [p, name] of [[ani, 'terang'], [gelap, 'gelap'], [host, 'layar']]) {
    await p.locator('h1 code span[style]').first().waitFor();
    const least = await contrast(p, 'h1 code span[style], main li code');
    ok(least >= 4.5, `code has enough contrast (${name}): ${least.toFixed(2)}`);
    ok((await tooWide(p)).length === 0, `code fits (${name})`);
    await shot(p, `kode-${name}`, { fullPage: true });
  }
  ok((await putus.locator('h1 code').innerText()).includes('def hitung(n):'), 'without the file the code is plain');
  // Terang atau gelap berganti di tengah soal.
  await gelap.emulateMedia({ colorScheme: 'light' }); await sleep(300);
  ok((await contrast(gelap, 'h1 code span[style]')) >= 4.5, 'colors follow a change to light mode');
  await gelap.emulateMedia({ colorScheme: 'dark' });
  await hostCtx.pages().at(-1).emulateMedia({ colorScheme: 'dark' }); await shot(host, 'layar-kode-gelap'); await host.emulateMedia({ colorScheme: 'light' });
  for (const p of [ani, gelap, putus, lambat]) await answer(p, 0);
  await main('Tampilkan hasil'); await ani.getByText('Yang dijumlahkan').waitFor();

  await main('Lanjut');
  await ani.locator('main ul .katex').first().waitFor(); await sleep(300);
  for (const [p, name] of [[ani, 'terang'], [gelap, 'gelap'], [putus, 'putus'], [host, 'layar']]) {
    const found = await tooWide(p);
    ok(found.length === 0, `nothing is wider than the screen (${name}) ${found.join('; ')}`);
    await shot(p, `panjang-${name}`, { fullPage: true });
  }
  const title = await ani.locator('h1').innerText();
  ok(title.includes('Harga $5 dan $10') && title.includes('$\\frac{1$'), 'money stays text and a broken formula shows its source');
  const wide = ani.locator('main ul button').first().locator('.rich-fit');
  ok(await wide.evaluate((e) => e.hasAttribute('data-wide') && e.hasAttribute('data-more') && e.scrollWidth > e.clientWidth), 'a formula that is too long scrolls and shows that there is more');
  const box = await wide.boundingBox();
  const touch = await ani.context().newCDPSession(ani);
  const finger = (type, x) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: box.y + box.height / 2 }] });
  await finger('touchStart', box.x + 200); for (const x of [180, 150, 110, 60]) { await finger('touchMove', box.x + x); await sleep(30); } await finger('touchEnd'); await sleep(400);
  ok((await wide.evaluate((e) => e.scrollLeft)) > 40 && (await ani.getByText('Seberapa yakin?').count()) === 0, 'a finger scrolls it without choosing');
  await ani.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await ani.getByText('Seberapa yakin?').waitFor(); ok(true, 'and a tap on it chooses the answer');
  ok((await tooWide(ani)).length === 0, 'also when it is the chosen answer');
  await shot(ani, 'hp-yakin'); await sure(ani);
  for (const p of [gelap, putus]) await answer(p, 1);
  // Diskusi dan jawab ulang.
  await answer(lambat, 0); await host.getByRole('button', { name: /^Diskusikan/ }).waitFor(); await main('Diskusikan');
  await ani.getByText('Jawaban pertamamu').waitFor(); await sleep(200);
  ok((await tooWide(ani)).length === 0 && (await tooWide(host)).length === 0, 'the discussion fits');
  await shot(ani, 'hp-diskusi', { fullPage: true });
  await main('Jawab ulang'); for (const p of [ani, gelap, putus, lambat]) { await p.getByText('jawab ulang').first().waitFor(); await answer(p, 1); }
  await main('Tampilkan hasil'); await ani.locator('main div code').first().waitFor(); await sleep(300);
  ok((await tooWide(ani)).length === 0 && (await tooWide(host)).length === 0, 'the last result fits');
  await shot(ani, 'hp-hasil-panjang', { fullPage: true }); await shot(host, 'layar-hasil-panjang');
  await main('Lihat hasil akhir'); await ani.getByText('Kuis selesai').waitFor(); await sleep(300);
  ok((await tooWide(ani)).length === 0 && (await ani.locator('main ol .katex').count()) === 5, 'the recap shows formulas and fits');
  await shot(ani, 'hp-rekap', { fullPage: true });
  ok([host, ani, gelap, putus, lambat].every((p) => p.checked > 5), 'no answer sent before the reveal');
  for (const p of [ani, gelap, putus, lambat]) await p.context().close();
  await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click(); await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
  await host.close();

  // Nomor persamaan, tanda baca panjang di belakang rumus, dan judul yang mengecil.
  {
    const long = 'a^2 + b^2 + c^2 + d^2 + e^2 = (a + b + c + d + e)^2';
    const quiz = await newQuiz('Nomor persamaan', [
      q(`$$${long} \\tag{1}$$`, [`Nilai $f(2)$${'.'.repeat(50)}`, '$$x + y = 5 \\tag{A}$$', '$20% \\times 50 = 10$'], 2, '$$\\begin{align}a &= b + c \\\\ d &= e \\tag{B}\\end{align}$$\nSelesai.'),
    ]);
    const { host, code, main } = await open(quiz);
    const p = await phone(code, 'Ani');
    /** Nomor yang menimpa rumusnya atau terpotong, dan jumlah nomor. */
    const tags = (page) => page.evaluate(() => [...document.querySelectorAll('main .katex-tag')].map((tag) => {
      const fit = tag.closest('.rich-fit'); fit.scrollLeft = 1e6;
      const t = tag.getBoundingClientRect(), f = Math.max(...[...tag.parentElement.querySelectorAll(':scope > .katex-base')].map((b) => b.getBoundingClientRect().right));
      const good = t.width > 5 && t.left > f && t.right <= fit.getBoundingClientRect().right + 2;
      fit.scrollLeft = 0;
      return good;
    }));
    const check = async (page, count, name) => {
      const found = await tags(page), wide = await tooWide(page);
      ok(found.length === count && found.every(Boolean), `equation numbers stand beside their formula (${name}): ${found}`);
      ok(wide.length === 0, `and everything fits (${name}) ${wide.join('; ')}`);
    };
    await main('Mulai'); await host.getByRole('button', { name: 'Lewati pemanasan' }).click();
    await p.locator('main ul .katex').first().waitFor(); await host.locator('main ul .katex').first().waitFor(); await sleep(300);
    await check(p, 2, 'HP'); await check(host, 2, 'layar');
    ok((await p.locator('main ul button').nth(2).locator('.katex-html').innerText()).replace(/\s/g, '').includes('20%×50=10'), 'a percent sign does not hide the rest');
    await shot(p, 'nomor-hp'); await shot(host, 'nomor-layar');
    await answer(p, 0); await main('Diskusikan'); await main('Jawab ulang');
    await p.getByText('jawab ulang').first().waitFor(); await answer(p, 1);
    // Judul mengecil saat jawaban ulang ditutup, dengan lebar yang sama. Lebar yang lalu diubah menghitung ulang ukuran rumusnya; hasilnya harus sama dengan yang sudah tampil.
    await host.getByRole('button', { name: /^Tampilkan hasil/ }).waitFor(); await sleep(300);
    const size = () => host.locator('main h1 .rich-fit').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    const before = await size();
    await host.setViewportSize({ width: 1000, height: 800 }); await sleep(200); await host.setViewportSize({ width: 1280, height: 800 }); await sleep(200);
    ok(Math.abs(before - (await size())) < 0.5, `a formula fits again when the title gets smaller: ${before} and ${await size()}`);
    await main('Tampilkan hasil'); await p.getByText('Selesai.').waitFor(); await host.getByText('Selesai.').waitFor(); await sleep(300);
    await check(p, 2, 'HP, hasil'); await check(host, 3, 'layar, hasil');
    await shot(p, 'nomor-hp-hasil', { fullPage: true }); await shot(host, 'nomor-layar-hasil');
    await main('Lihat hasil akhir'); await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click(); await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
    await p.context().close(); await host.close();
  }

  // Jendela layar kelas berubah saat soal terbuka. Ukuran rumusnya harus sama dengan sesudah halaman dimuat ulang.
  {
    const sum = (n) => `$$${'abcdefghijklmnopqrstuvwxyz'.slice(0, n).split('').map((c) => `${c}^2`).join(' + ')}$$`;
    const quiz = await newQuiz('Ukuran layar', [q(sum(20), [sum(9), `$\\frac{${sum(5).slice(2, -2)}}{2}$`, 'Tidak ada'], 1)]);
    const { host, code, main } = await open(quiz);
    const p = await phone(code, 'Ani');
    await main('Mulai'); await host.getByRole('button', { name: 'Lewati pemanasan' }).click();
    await host.locator('main ul .katex').first().waitFor();
    const size = async (width, height) => { await host.setViewportSize({ width, height }); await sleep(400); };
    const sizes = () => host.locator('main .rich-fit').evaluateAll((all) => all.map((e) => Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10));
    const same = (a, b) => a.length === 3 && a.every((v, i) => Math.abs(v - b[i]) < 0.6);
    for (const [name, from, to] of [['only higher', [1920, 950], [1920, 1080]], ['only lower', [1920, 1080], [1920, 700]], ['larger', [1000, 800], [1920, 1080]], ['smaller', [1920, 1080], [1000, 800]], ['only wider, with the same text size', [1000, 600], [1920, 600]]]) {
      await size(...from); await host.reload(); await host.locator('main ul .katex').first().waitFor(); await sleep(400);
      const before = (await sizes())[2];
      await size(...to);
      const found = await sizes(), wide = await tooWide(host);
      if (name === 'larger') await shot(host, 'layar-membesar');
      await host.reload(); await host.locator('main ul .katex').first().waitFor(); await sleep(400);
      const fresh = await sizes();
      ok(same(found, fresh) && wide.length === 0, `formulas follow a window that gets ${name}: ${found} and ${fresh} ${wide.join('; ')}`);
      if (name.startsWith('only wider')) ok(before < fresh[2], `and there was one to grow: ${before}`);
    }
    await size(1280, 800);
    await answer(p, 0); await main('Tampilkan hasil'); await host.getByText('Jawaban benar').first().waitFor(); await sleep(300);
    ok((await tooWide(host)).length === 0, 'and the result fits'); await shot(host, 'layar-ukuran-hasil');
    await main('Lihat hasil akhir'); await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click(); await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
    await p.context().close(); await host.close();
  }

  // Rekap di HP dari kuis yang sangat panjang (lebih dari 30.000 huruf): soal dipendekkan, tanpa memotong rumus dan tanpa membuat rumus baru dari kode atau harga.
  {
    const fill = (start, end = '') => start + 'kata '.repeat(400).slice(0, 2000 - start.length - end.length) + end;
    const quiz = await newQuiz('Sangat panjang', [
      q(fill(`Harga $5 untuk satu buku ($x + 1$), ${'lalu '.repeat(48)}$\\frac{a + b + c}{d + e + f} + g$ `), ['$x$', 'Dua'], 1),
      q(`\`\`\`php\n${'$total=$harga; $b=$c + $d;\n'.repeat(70)}\`\`\`\nApa hasilnya?`, ['`$b`', 'Dua'], 1),
      ...Array.from({ length: 14 }, (_, i) => q(fill(`Soal ${i + 3} `), ['Ya', 'Tidak'], 1)),
    ]);
    const { host, code, main } = await open(quiz);
    const p = await phone(code, 'Ani');
    await main('Mulai'); await host.getByRole('button', { name: 'Lewati pemanasan' }).click();
    await p.locator('h1 .katex').nth(1).waitFor(); ok((await p.locator('h1').innerText()).length > 1500, 'a long question is complete while it is played');
    await sleep(700); // taps are ignored just after the formulas appear
    await answer(p, 0); await main('Tampilkan hasil'); await main('Lanjut');
    await p.locator('h1 code').waitFor(); await answer(p, 0); await main('Tampilkan hasil');
    await host.getByRole('button', { name: 'Akhiri kuis' }).click(); await host.locator('dialog, [role=alertdialog]').getByRole('button', { name: 'Akhiri kuis' }).click();
    await p.getByText('Kuis selesai').waitFor(); await p.locator('main ol code span[style]').first().waitFor(); await sleep(300);
    const [first, second] = await p.locator('main ol li').evaluateAll((all) => all.map((li) => {
      const e = li.querySelector('p');
      return { text: e.innerText, length: e.textContent.length, math: e.querySelectorAll('.katex').length, code: e.querySelector('code')?.innerText ?? '' };
    }));
    ok(first.math === 1 && first.text.includes('Harga $5 untuk satu buku (') && !first.text.includes('frac') && first.text.endsWith('lalu…') && first.length < 400, `a long question ends before the formula that does not fit: ${first.text.slice(-30)}`);
    ok(second.math === 0 && second.code.startsWith('$total=$harga; $b=$c + $d;\n$total') && second.code.endsWith('…') && second.length < 320, `shortened code stays code: ${second.code.slice(-30)}`);
    ok((await tooWide(p)).length === 0, 'and the recap fits'); await shot(p, 'hp-rekap-pendek', { fullPage: true });
    await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click(); await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
    await p.context().close(); await host.close();
  }

  // Soal pemanasan yang ditulis di halaman pengaturan, di HP. Hanya soal itu yang memakai rumus.
  {
    const quiz = await newQuiz('Pemanasan berumus', [q('Satu?', ['Ya', 'Tidak'], 1)]);
    const c = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID', storageState: await hostCtx.storageState() });
    const s = await c.newPage(); watch(s, 'pengaturan');
    await s.goto(`${base}/host?atur=${quiz}`); await s.getByRole('button', { name: 'Lanjutan' }).click();
    const row = s.locator('[data-setting="warmup.question"]');
    await row.waitFor(); await sleep(500);
    ok(s.lazy.length === 0, `the settings load neither without math: ${s.lazy}`);
    await row.getByRole('button', { name: /^Ubah soal/ }).click();
    await s.locator('#q-text').fill(`Berapa $\\frac{1}{2} + \\frac{1}{2}$, ${LONG}?`);
    await s.locator('#q-option-1').fill('$\\frac{1$');
    await row.getByText('Rumus ini tidak bisa ditampilkan: $\\frac{1$').waitFor(); ok(true, 'the warm-up form explains a broken formula');
    await s.locator('#q-option-1').fill('$1$');
    await row.locator('p .katex').first().waitFor(); ok(true, 'the settings show the formula of the warm-up question');
    await row.getByText('Cara menulis rumus dan kode').click(); await row.locator('details .katex').first().waitFor(); await sleep(300);
    const found = await tooWide(s);
    ok(found.length === 0, `and everything fits (pengaturan) ${found.join('; ')}`);
    await row.evaluate((e) => { e.scrollIntoView(); scrollBy(0, -90); }); await shot(s, 'pengaturan-pemanasan');
    for (let i = 0; !JSON.stringify((await send('GET', `/api/quizzes/${quiz}/settings`)).values).includes('"$1$"'); i++) { if (i > 40) throw new Error('the warm-up question is not saved'); await sleep(300); }
    {
      // HP diputar: rumus yang tadi mengecil tumbuh lagi.
      const t = await c.newPage(); watch(t, 'pengaturan diputar');
      await t.route(/\/api\/quizzes\/\d+\/settings$/, async (r) => {
        if (r.request().method() !== 'GET') return r.abort();
        const answer = await r.fetch(), page = await answer.json();
        page.values['warmup.question'].text = '$\\frac{a^2 + b^2 + c^2 + d^2 + e^2 + f^2 + g^2 + h^2 + i^2 + j^2}{2}$';
        await r.fulfill({ response: answer, json: page });
      });
      await t.goto(`${base}/host?atur=${quiz}`);
      const formula = t.locator('[data-setting="warmup.question"] p .rich-fit'), size = () => formula.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      const show = async () => { await t.getByRole('button', { name: 'Lanjutan' }).click(); await formula.locator('.katex').first().waitFor(); await sleep(300); };
      await show(); const small = await size();
      await t.setViewportSize({ width: 740, height: 360 }); await sleep(400); const turned = await size();
      await t.reload(); await show(); const fresh = await size();
      ok(small < fresh && Math.abs(turned - fresh) < 0.3, `the formula in the settings grows with the screen: ${small}, ${turned}, and ${fresh}`);
      await t.close();
    }
    await c.close();
    const { host, code, main } = await open(quiz);
    const p = await phone(code, 'Ani'); await sleep(1000);
    ok(p.lazy.some((f) => f.startsWith('katex-')), 'math that only the warm-up has is loaded in the waiting room');
    await main('Mulai'); await p.locator('h1 .katex').first().waitFor(); await host.locator('h1 .katex').first().waitFor(); await sleep(300);
    ok((await tooWide(p)).length === 0 && (await tooWide(host)).length === 0, 'the warm-up with a formula fits');
    // Guru juga bisa mengajar dari HP.
    await host.setViewportSize({ width: 360, height: 740 }); await sleep(400);
    const small = await tooWide(host); ok(small.length === 0, `also on the teacher's phone ${small.join('; ')}`);
    await shot(p, 'pemanasan-hp'); await shot(host, 'pemanasan-guru-hp', { fullPage: true });
    await host.setViewportSize({ width: 1280, height: 800 });
    await host.getByRole('button', { name: 'Lewati pemanasan' }).click(); await p.getByText('Satu?').waitFor(); await answer(p, 0);
    await main('Tampilkan hasil'); await main('Lihat hasil akhir'); await p.getByText('Kuis selesai').waitFor();
    await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click(); await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
    await p.context().close(); await host.close();
  }

  // Editor: pratinjau, peringatan yang tidak menghalangi, dan petunjuk.
  const wideCtx = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2, locale: 'id-ID', storageState: await hostCtx.storageState() });
  const e = await wideCtx.newPage(); watch(e, 'editor');
  await e.goto(`${base}/host?edit=${quiz}`);
  await e.locator('[data-preview] h1 .katex').first().waitFor();
  ok((await e.locator('[data-preview] ul .katex').count()) === 4, 'the preview shows the formulas');
  ok((await e.locator('ol .line-clamp-2').first().locator('.katex').count()) === 3, 'the list too');
  await shot(e, 'editor');
  await e.locator('#q-text').fill('Berapa $\\frac{1$ dari $10?');
  await e.getByText('Rumus ini tidak bisa ditampilkan: $\\frac{1$').waitFor();
  ok((await e.locator('#q-text').getAttribute('aria-describedby')).includes('q-text-math') && (await e.locator('#q-text').getAttribute('aria-invalid')) === null, 'a broken formula is explained at its field');
  await e.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 }); await sleep(300);
  await e.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 });
  ok((await send('GET', `/api/quizzes/${quiz}/questions`)).questions[0].text === 'Berapa $\\frac{1$ dari $10?', 'and it is saved anyway');
  ok((await send('GET', '/api/quizzes')).quizzes.find((one) => one.id === quiz).unfinished === 0, 'as a finished question');
  await shot(e, 'editor-peringatan');
  await e.locator('#q-text').fill('Berapa $\\frac{1}{2}$?');
  await e.getByText('Rumus ini tidak bisa ditampilkan').waitFor({ state: 'detached' }); ok(true, 'the note goes when the formula is right');
  // Perintah buatan sendiri bisa membuat rumus pendek menjadi jutaan huruf dan membekukan semua layar.
  const start = Date.now();
  await e.locator('#q-text').fill(`$$\\def\\a{${'\\frac12'.repeat(200)}}${'\\a'.repeat(280)}$$`);
  await e.getByText('Perintah buatan sendiri, seperti dengan \\def atau \\newcommand, tidak bisa dipakai.').waitFor();
  ok(Date.now() - start < 3000 && (await e.locator('[data-preview] h1').innerText()).startsWith('$$\\def'), `a formula that defines commands is refused and explained at once: ${Date.now() - start} ms`);
  await shot(e, 'editor-perintah');
  // Daftar soal: rumus yang hanya ada dalam bentuk besar tetap tampil, sebaris dengan teksnya.
  await e.locator('#q-text').fill('Dari $$x + y = 5 \\tag{1}$$ dan $$\\begin{align}a &= b\\end{align}$$ hitung');
  const line = e.locator('ol .line-clamp-2').first();
  await line.locator('.katex-tag').nth(1).waitFor();
  ok(await line.evaluate((l) => !l.innerText.includes('$$') && !l.querySelector('.katex-display') && [...l.querySelectorAll('.katex-tag')].every((t) => t.getBoundingClientRect().left > t.previousElementSibling.getBoundingClientRect().right)), 'the list shows numbered equations on the line');
  // Nomor dari align dihitung CSS untuk seluruh halaman, jadi daftar di depannya tidak boleh ikut menghitung untuk pratinjau.
  ok(await line.evaluate((l) => getComputedStyle(l).counterReset.includes('katexEqnNo')), 'and counts its numbers apart from the preview');
  await shot(e, 'editor-daftar-nomor');
  await e.getByText('Cara menulis rumus dan kode').click();
  await e.locator('details .katex').first().waitFor(); await e.locator('details code span[style]').first().waitFor();
  await shot(e, 'editor-petunjuk');
  await e.close();
  const small = await (await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID', colorScheme: 'dark', storageState: await hostCtx.storageState() })).newPage(); watch(small, 'editor HP');
  await small.goto(`${base}/host?edit=${quiz}`);
  await small.locator('ol button').nth(2).click();
  await small.getByText('Cara menulis rumus dan kode').click(); await small.locator('details .katex').first().waitFor();
  const found = await tooWide(small); ok(found.length === 0, `the editor fits on a phone ${found.join('; ')}`);
  await shot(small, 'editor-hp', { fullPage: true });
  await small.getByRole('button', { name: 'Lihat di HP' }).click(); await small.locator('dialog [data-preview] .katex').first().waitFor();
  await shot(small, 'editor-hp-pratinjau');
} catch (error) {
  problems.push(error.stack.split('\n').slice(0, 6).join('\n'));
}
for (const id of made) await api.fetch(`${base}/api/quizzes/${id}`, { method: 'DELETE' });
await browser.close();
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
