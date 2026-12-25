#!/usr/bin/env node
// Memainkan satu kuis contoh penuh: satu guru dan lima pemain, lewat layar aslinya. Server harus sudah menyala.
//   npm i --prefix <folder sementara> playwright-core
//   PW=<folder sementara> node main-kuis.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: layar guru di HP (320 dan 360 px), Kuis saya (duplikat, ganti nama, buat, hapus), masuk, taruhan, diskusi, jawab ulang, nilai, muat ulang di tengah soal, jendela kedua, hasil akhir, galat konsol, dan
// jawaban benar tidak terkirim sebelum dibuka. Editor soal dicoba oleh main-editor.mjs. Angkanya mengikuti server/sample-quiz.json dan setelan bawaan.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argumen, chrome } from './chrome.mjs';
if (!process.env.PW) { console.error('Isi PW dengan folder tempat playwright-core dipasang.'); process.exit(2); }
const { chromium } = createRequire(resolve(process.env.PW) + '/')('playwright-core');
const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : join(process.env.PW, 'out');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: chrome(), args: argumen });
const base = process.env.BASE ?? 'http://localhost:3109';
const problems = [], ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) problems.push(m); };
const watch = (page, who) => {
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${who}: ${m.text()}`));
  page.on('websocket', (ws) => ws.on('framereceived', ({ payload }) => {
    let s; try { s = JSON.parse(payload); } catch { return; }
    if (s.type === 'state') page.last = s;
    if (s.type !== 'state' || ['result', 'finished'].includes(s.phase)) return;
    page.checked = (page.checked ?? 0) + 1;
    if (s.reveal || s.host?.key || s.host?.leaderboard || s.me?.right != null) problems.push(`${who}: answer visible in ${s.phase}: ${payload.slice(0, 300)}`);
  }));
};
// Seperti setelan question_on_phone: false: teks soal dan pilihan tidak sampai ke HP.
let hideText = true;
const withoutText = (page) => page.routeWebSocket(/\/ws/, (ws) => {
  const server = ws.connectToServer();
  server.onMessage((payload) => {
    const s = JSON.parse(payload);
    if (hideText && s.question) { s.question.text = ''; s.question.options = s.question.options.map(() => ''); }
    ws.send(JSON.stringify(s));
  });
});
const hostCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: 'id-ID' });
await hostCtx.addInitScript(() => { window.sockets = []; window.WebSocket = class extends WebSocket { constructor(...a) { super(...a); sockets.push(this); } }; });
const host = await hostCtx.newPage(); watch(host, 'host');
const shot = async (p, name) => { await p.waitForTimeout(350); await p.screenshot({ path: join(out, `${name}.png`) }); };
// Layar guru di HP (K-080): tidak bisa digeser ke samping, dan semua tombol kendali utuh di dalam layar dan cukup besar untuk jari.
// Harus isMobile: di HP, isi yang terlalu lebar ikut melebarkan halaman, sehingga bilah di bawah keluar dari layar. Jendela desktop yang disempitkan tidak begitu.
// HP ini menampilkan keadaan terakhir dari jendela guru tanpa menyambung ke server, supaya tidak mengambil alih kuisnya.
const phones = [];
for (const width of [320, 360]) {
  const c = await browser.newContext({ viewport: { width, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID' });
  await c.addInitScript(() => { localStorage.clear(); history.replaceState({ type: 'host', code: '0', token: '0', joinUrl: 'http://localhost', claim: null }, ''); });
  const p = await c.newPage(); watch(p, `teacher phone ${width}`);
  await p.routeWebSocket(/\/ws/, (ws) => ws.onMessage(() => ws.send(JSON.stringify(p.show))));
  phones.push([width, p]);
}
const bar = async (phase, state = host.last) => {
  for (const [width, p] of phones) {
    p.show = state; await p.goto(`${base}/host`); await p.locator('nav button').first().waitFor();
    const bad = await p.evaluate((width) => {
      const view = visualViewport, bad = [], name = (e) => (e.getAttribute('aria-label') ?? e.innerText).split('\n')[0].slice(0, 30);
      const wide = Math.max(document.documentElement.scrollWidth, innerWidth, view.width);
      if (wide > width) bad.push(`the page is ${Math.round(wide)} px wide`);
      for (const e of document.querySelectorAll('main :is(h1, h2, p, li, dt, dd, [role=timer])')) if (e.getBoundingClientRect().right > width + 1) bad.push(`text: ${name(e)}`);
      for (const b of document.querySelectorAll('nav button')) {
        const r = b.getBoundingClientRect();
        if (b.scrollWidth > b.clientWidth || r.left < 0 || r.right > width || r.top < 0 || r.bottom > view.height || r.height < 44 || r.width < 44) bad.push(`button: ${name(b)}`);
      }
      return bad;
    }, width);
    ok(bad.length === 0, `the teacher's screen fits a phone of ${width} px: ${phase}${bad.length ? ` (${bad.join(', ')})` : ''}`);
    if (width === 360) await shot(p, `hp-guru-${phase}`);
  }
};
// Kuis saya: duplikat kuis contoh, ganti namanya, buat dan hapus kuis kosong, lalu buka duplikatnya.
const title = `Uji ${Date.now()}`, dialog = host.getByRole('dialog').or(host.getByRole('alertdialog'));
const fill = async (text) => { await dialog.getByLabel('Judul kuis').fill(text); await dialog.getByRole('button', { name: 'Simpan' }).click(); await dialog.waitFor({ state: 'detached' }); };
await host.goto(base + '/host');
await host.getByRole('button', { name: 'Duplikat Dasar Algoritma', exact: true }).click();
ok((await dialog.getByLabel('Judul kuis').inputValue()) === 'Salinan Dasar Algoritma', 'a copy gets a new title');
await fill(`${title} salinan`);
await host.getByRole('button', { name: `Ganti nama ${title} salinan`, exact: true }).click(); await fill(title);
await host.getByRole('button', { name: 'Buat kuis' }).click();
await dialog.getByLabel('Judul kuis').fill(`${title} kosong`); await dialog.getByRole('button', { name: 'Buat dan tulis soal' }).click();
await host.getByRole('button', { name: 'Tulis soal pertama' }).waitFor(); ok(true, 'a new quiz opens the editor');
const empty = new URL(host.url()).searchParams.get('edit');
await host.getByRole('link', { name: 'Kuis saya' }).click();
await host.getByRole('heading', { name: 'Kuis saya' }).waitFor();
await shot(host, 'host-quizzes');
await host.goto(`${base}/host?kuis=${empty}`);
await host.getByText('Kuis ini belum punya soal').waitFor();
ok((await host.getByRole('button', { name: 'Buka ruang tunggu' }).count()) === 0, 'a quiz without questions cannot be opened');
await host.getByRole('link', { name: 'Kuis saya' }).click();
await host.getByRole('button', { name: `Hapus ${title} kosong`, exact: true }).click();
await dialog.getByRole('button', { name: 'Hapus' }).click(); await dialog.waitFor({ state: 'detached' });
ok((await host.getByRole('link', { name: `Edit soal ${title}`, exact: true }).count()) === 1 && (await host.getByText(`${title} kosong`, { exact: true }).count()) === 0, 'the deleted quiz is gone and the renamed one is left');
await host.getByRole('link', { name: title, exact: true }).click();
await host.getByRole('button', { name: 'Buka ruang tunggu' }).click();
// Tutup ruang, buka lagi, muat ulang: ruang yang baru harus tetap diingat.
await host.getByRole('button', { name: 'Tutup ruang' }).click(); await dialog.getByRole('button', { name: 'Tutup ruang' }).click();
await host.getByRole('button', { name: 'Buka ruang tunggu' }).click(); await host.locator('p.text-8xl').waitFor();
await host.reload(); await host.locator('p.text-8xl').waitFor(); ok(true, 'a second room survives a reload');
const code = (await host.locator('p.text-8xl').innerText()).replace(/\D/g, '');
const names = ['Rani', 'Bima', 'Sari', 'Dimas', 'Putri'], players = [];
for (const n of names) {
  const c = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID' });
  const p = await c.newPage(); watch(p, n);
  if (n === 'Putri') await withoutText(p);
  await p.goto(`${base}/?kode=${code}`);
  await p.getByLabel('Nama panggilan').fill(n);
  await p.getByRole('button', { name: 'Masuk' }).click();
  await p.getByText(`Halo, ${n}`).waitFor();
  players.push(p);
}
await host.getByText('5 peserta').waitFor();
const main = (name) => host.getByRole('button', { name: new RegExp(`^${name}`) }).click();
const pick = (p, i) => p.locator('main ul button').nth(i).click();
const sure = async (p, i) => { await p.getByText('Seberapa yakin?').waitFor(); await p.locator('main ul button').nth(i).click(); };
const answer = async (p, i, l) => { await pick(p, i); await sure(p, l); };
await bar('lobby'); await shot(host, 'host-lobby'); await shot(players[0], 'phone-lobby');
await main('Mulai');
await host.getByRole('button', { name: 'Lewati pemanasan' }).waitFor(); await bar('warmup');
await host.getByRole('button', { name: 'Lewati pemanasan' }).click();
await players[0].getByText('quicksort').waitFor();
await shot(players[0], 'phone-answer'); 
await players[4].getByText('Pilih huruf sesuai layar kelas').waitFor();
ok((await players[4].locator('main ul button span').first().boundingBox()).height > 50, 'Putri: large letters when the question is hidden on phones');
hideText = false;
// Jendela kedua di browser yang sama (K-079): judul kuis dan /host tidak mengambil alih kuis ini; hanya "Lanjutkan" yang boleh.
const here = (p) => p.getByRole('button', { name: 'Lanjutkan di sini' });
const remember = (code, token) => second.evaluate((room) => localStorage.setItem('kuis:host', JSON.stringify(room)), { type: 'host', code, token, joinUrl: base });
const live = (p) => p.getByRole('button', { name: /^Tutup soal/ }), resume = (p) => p.getByRole('link', { name: 'Lanjutkan kuis yang berjalan' });
const replaced = (p) => p.getByText('Kuis ini dibuka di jendela lain.');
const still = async (m) => { await second.waitForTimeout(500); ok((await live(host).isVisible()) && !(await live(second).isVisible()), m); };
const second = await hostCtx.newPage(); watch(second, 'second window');
await second.goto(`${base}/host?daftar`);
await second.getByRole('link', { name: title, exact: true }).click();
const offered = await resume(second).or(live(second)).first().waitFor().then(() => resume(second).isVisible());
ok(offered && (await second.getByRole('heading', { name: title }).isVisible()), 'a quiz title in a second window opens its start page, which offers the running game');
await still('and the game stays in the first window');
await shot(second, 'host-start-while-running');
if (offered) {
  await second.goto(`${base}/host`); await resume(second).waitFor();
  await still('the teacher address in a second window does not take it over either');
  await host.reload(); await live(host).waitFor(); ok(true, 'the first window reloads into the same question');
  await second.goto(`${base}/host?kuis=${new URL(host.url()).searchParams.get('kuis')}`); await resume(second).click();
  await live(second).waitFor(); await replaced(host).waitFor(); ok(true, 'choosing to go on takes the game over');
  await second.reload(); await live(second).waitFor(); ok(true, 'and a reload stays in it');
  await host.reload(); await host.waitForTimeout(500);
  ok((await live(second).isVisible()) && (await replaced(host).isVisible()), 'a reload of the replaced window does not take it back');
  await here(host).click(); await live(host).waitFor(); await replaced(second).waitFor();
  // Tombol kembali: langsung masuk lagi, kecuali jendela lain sudah melanjutkan kuisnya.
  await host.goto(`${base}/host?daftar`); await resume(host).waitFor();
  await host.goBack(); await live(host).waitFor(); ok(true, 'the back button returns straight to the game');
  await host.goto(`${base}/host?daftar`); await resume(host).waitFor();
  await second.goto(`${base}/host?daftar`); await resume(second).click(); await live(second).waitFor();
  await host.goBack(); await host.waitForTimeout(700);
  ok((await live(second).isVisible()) && (await replaced(host).isVisible()), 'the back button does not take the game back from the other window');
  if (await here(host).isVisible()) await here(host).click();
  await live(host).waitFor();
  // Koneksi terputus: menyambung lagi sendiri, kecuali jendela lain sudah melanjutkan kuisnya.
  await host.evaluate(() => sockets.at(-1).close()); await host.waitForFunction(() => sockets.length > 1 && sockets.at(-1).readyState === 1);
  await host.waitForTimeout(300); ok(await live(host).isVisible(), 'a lost connection returns to the game by itself');
  await host.evaluate(() => { const ws = sockets.at(-1); window.drop = ws.onclose; ws.onclose = null; });
  await second.goto(`${base}/host?daftar`); await resume(second).click(); await live(second).waitFor();
  await host.evaluate(() => drop(new CloseEvent('close', { code: 1006 }))); await host.waitForTimeout(1500);
  ok((await live(second).isVisible()) && (await replaced(host).isVisible()), 'nor does a window that was offline in the meantime');
  if (await here(host).isVisible()) await here(host).click();
  await live(host).waitFor();
  // Ruang kedua dari jendela lain: setiap jendela tetap pada kuisnya sendiri.
  await second.goto(`${base}/host?kuis=0`); await second.getByRole('button', { name: 'Buka ruang tunggu' }).click();
  await second.getByRole('button', { name: 'Tutup ruang' }).waitFor();
  await host.reload(); await live(host).waitFor();
  ok(await second.getByRole('button', { name: 'Tutup ruang' }).isVisible(), 'with a second room open, a reload returns to its own game');
  await second.reload(); await second.getByRole('button', { name: 'Tutup ruang' }).waitFor(); ok(await live(host).isVisible(), 'and so does the window of the second room');
  // "Lanjutkan di sini" untuk ruang yang sudah ditutup tidak boleh menghapus kuis lain yang masih berjalan.
  const third = await hostCtx.newPage(); watch(third, 'third window');
  await third.goto(`${base}/host`); await resume(third).click(); await replaced(second).waitFor();
  await third.getByRole('button', { name: 'Tutup ruang' }).click();
  await third.getByRole('alertdialog').getByRole('button', { name: 'Tutup ruang' }).click();
  await third.getByRole('heading', { name: 'Kuis saya' }).waitFor(); await third.close();
  await remember(host.last.code, await host.evaluate(() => history.state.token));
  await here(second).click(); await second.getByRole('button', { name: 'Buka ruang tunggu' }).waitFor();
  ok((await resume(second).isVisible()) && (await second.evaluate(() => JSON.parse(localStorage.getItem('kuis:host'))?.code)) === host.last.code, 'a closed room does not make the browser forget the other game');
}
await answer(players[1], 1, 1); await answer(players[2], 0, 2); await answer(players[3], 1, 2);
await shot(host, 'host-question'); await bar('question');
await pick(players[0], 1); await players[0].getByText('Seberapa yakin?').waitFor(); await shot(players[0], 'phone-confidence');
await sure(players[0], 2); await answer(players[4], 3, 0);
await host.getByRole('button', { name: /^Diskusikan/ }).waitFor();
await shot(host, 'host-split'); await bar('split');
await main('Diskusikan'); await players[0].getByText('Jawaban pertamamu').waitFor();
await shot(host, 'host-discussion'); await bar('discussion'); await shot(players[0], 'phone-discussion');
await main('Jawab ulang');
await players[0].getByText('jawab ulang').first().waitFor(); await bar('revote'); await bar('paused', { ...host.last, phase: 'paused' });
for (const [i, a] of [[0, [1, 2]], [1, [1, 2]], [2, [1, 1]], [3, [1, 2]], [4, [0, 1]]]) await answer(players[i], ...a);
await shot(host, 'host-before-after'); await bar('closed');
await main('Tampilkan hasil');
await players[0].getByText('Benar', { exact: true }).waitFor();
await shot(host, 'host-result'); await bar('result'); await shot(players[0], 'phone-result');
ok((await players[0].locator('p.text-6xl').innerText()) === '+1.000', 'Rani: half of 1000 + half of 1000 = +1.000');
ok((await players[2].locator('p.text-6xl').innerText()) === '−50', 'Sari: half of −800 + half of +700 = −50');
const right = [1, 1, 3, 0];
for (let q = 0; q < 4; q++) {
  await main('Lanjut');
  await players[0].getByText(`Soal ${q + 2} dari 5`).waitFor();
  if (q === 1) {
    await players[1].reload(); await players[1].getByText('Soal 3 dari 5').waitFor(); ok(true, 'Bima reloads and returns to the same question');
  }
  for (let i = 0; i < 5; i++) await answer(players[i], (i + q) % 5 === 4 ? (right[q] ? 0 : 1) : right[q], (i + q) % 3 === 0 ? 2 : 1);
  await main('Tampilkan hasil');
  await players[0].getByText('Peringkat').waitFor();
}
await main('Lihat hasil akhir');
await host.getByText('Kuis selesai').waitFor(); await players[2].getByText('Kuis selesai').waitFor();
await shot(host, 'host-finish'); await bar('finished'); await shot(players[2], 'phone-recap'); await shot(players[0], 'phone-recap-winner');
// Kuis yang sudah selesai atau sudah tidak ada di server tidak ditawarkan lagi, tetapi layar akhirnya tetap bisa dimuat ulang.
const start = `${base}/host?kuis=0`, openMain = second.getByRole('button', { name: 'Buka ruang tunggu' });
const fresh = async (m) => { await second.goto(start); await openMain.waitFor(); await second.waitForTimeout(300); ok(!(await resume(second).isVisible()) && (await openMain.getAttribute('class')).includes('bg-accent'), m); };
await fresh('a finished game is not offered on the start page');
await host.reload(); await host.getByText('Kuis selesai').waitFor(); ok(true, 'the final screen can be loaded again');
await remember(host.last.code, await host.evaluate(() => history.state.token)); await fresh('nor is it when it finished without this browser');
await remember('000000', 'x'); await fresh('a game that the server no longer has is not offered');
await remember('000000', 'x'); await second.route('**/api/games/check', (r) => r.fulfill({ status: 503, json: { error: 'failed' } }));
await second.goto(start); await openMain.waitFor(); ok(await resume(second).isVisible(), 'without an answer from the server, the game is still offered');
problems.splice(0, problems.length, ...problems.filter((p) => !/^second window: .*503/.test(p)));
await second.close();
await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click();
await host.getByRole('link', { name: title, exact: true }).waitFor(); ok(true, 'after the game the teacher is back at the list');
console.log('state messages checked', host.checked, players.map((p) => p.checked));
ok(host.checked > 5 && players.every((p) => p.checked > 5), 'no answer sent before the reveal');
await browser.close();
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
