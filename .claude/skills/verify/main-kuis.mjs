#!/usr/bin/env node
// Memainkan satu kuis contoh penuh: satu guru dan lima pemain, lewat layar aslinya. Server harus sudah menyala.
//   npm i --prefix <folder sementara> playwright-core
//   PW=<folder sementara> node main-kuis.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: bilah kendali guru di 320 dan 360 px, Kuis saya (duplikat, ganti nama, buat, hapus), masuk, taruhan, diskusi, jawab ulang, nilai, muat ulang di tengah soal, jendela kedua, hasil akhir, galat konsol, dan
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
const host = await hostCtx.newPage(); watch(host, 'host');
const shot = async (p, name) => { await p.waitForTimeout(350); await p.screenshot({ path: join(out, `${name}.png`) }); };
// Bilah kendali guru di layar sempit (K-080): semua tombol utuh di dalam layar dan cukup besar untuk jari.
const bar = async (phase) => {
  for (const width of [320, 360]) {
    await host.setViewportSize({ width, height: 780 }); await host.waitForTimeout(100);
    const bad = await host.locator('nav button').evaluateAll((all) => all.map((b) => [b.getAttribute('aria-label') ?? b.innerText.split('\n')[0], b.getBoundingClientRect(), b.scrollWidth > b.clientWidth])
      .filter(([, r, cut]) => cut || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || r.height < 44 || r.width < 44).map(([name]) => name));
    ok(bad.length === 0, `the control bar fits ${width} px: ${phase}${bad.length ? ` (not: ${bad.join(', ')})` : ''}`);
    if (width === 360) await shot(host, `hp-kendali-${phase}`);
  }
  await host.setViewportSize({ width: 1280, height: 800 });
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
  await host.reload(); await resume(host).waitFor();
  await host.waitForTimeout(500); ok(await live(second).isVisible(), 'a reload of the replaced window does not take it back');
  await resume(host).click(); await live(host).waitFor(); await replaced(second).waitFor();
  // Ruang kedua dari jendela lain: setiap jendela tetap pada kuisnya sendiri.
  await second.goto(`${base}/host?kuis=0`); await second.getByRole('button', { name: 'Buka ruang tunggu' }).click();
  await second.getByRole('button', { name: 'Tutup ruang' }).waitFor();
  await host.reload(); await live(host).waitFor();
  ok(await second.getByRole('button', { name: 'Tutup ruang' }).isVisible(), 'with a second room open, a reload returns to its own game');
  await second.getByRole('button', { name: 'Tutup ruang' }).click();
  await second.getByRole('alertdialog').getByRole('button', { name: 'Tutup ruang' }).click();
  await second.getByRole('button', { name: 'Buka ruang tunggu' }).waitFor();
}
await second.close();
await answer(players[1], 1, 1); await answer(players[2], 0, 2); await answer(players[3], 1, 2);
await shot(host, 'host-question'); await bar('question');
await pick(players[0], 1); await players[0].getByText('Seberapa yakin?').waitFor(); await shot(players[0], 'phone-confidence');
await sure(players[0], 2); await answer(players[4], 3, 0);
await host.getByRole('button', { name: /^Diskusikan/ }).waitFor();
await shot(host, 'host-split'); await bar('split');
await main('Diskusikan'); await players[0].getByText('Jawaban pertamamu').waitFor();
await shot(host, 'host-discussion'); await bar('discussion'); await shot(players[0], 'phone-discussion');
await main('Jawab ulang');
await players[0].getByText('jawab ulang').first().waitFor();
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
await host.getByRole('button', { name: 'Kembali ke Kuis saya' }).click();
await host.getByRole('link', { name: title, exact: true }).waitFor(); ok(true, 'after the game the teacher is back at the list');
console.log('state messages checked', host.checked, players.map((p) => p.checked));
ok(host.checked > 5 && players.every((p) => p.checked > 5), 'no answer sent before the reveal');
await browser.close();
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
