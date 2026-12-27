#!/usr/bin/env node
// Mencoba halaman masuk peserta dengan nomor ID (K-025) di aplikasi dan server aslinya. Server harus sudah menyala.
//   PW=<folder playwright-core> node main-nomor.mjs [--out DIR]   (BASE=http://localhost:3110 untuk port lain)
// Yang diperiksa: nomor ID mati, boleh kosong, dan wajib; kode salah, nama terpakai (juga sesudah nomor diminta), terlalu panjang, ubah nama atau kode, muat ulang, dikeluarkan lalu dipakai
// orang lain, ruang dikunci lalu dipakai orang lain, tempelan yang sangat panjang, ukuran tombol, dan nomor ID tidak pernah dikirim ke layar mana pun atau tersimpan di HP. Isinya di database diperiksa oleh go test.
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
const problems = [], received = [], made = [];
let passed = 0;
const is = (name, got, want = true) => {
  const good = JSON.stringify(got) === JSON.stringify(want);
  good ? passed++ : problems.push(name);
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const watch = (page, who) => {
  page.sent = [];
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && problems.push(`${who}: ${m.text()}`));
  page.on('websocket', (ws) => {
    ws.on('framereceived', ({ payload }) => received.push(String(payload)));
    ws.on('framesent', ({ payload }) => page.sent.push(JSON.parse(payload)));
  });
};
const laptop = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: 'id-ID' });

/** Kuis dengan pengaturan ini, dan ruang tunggunya di jendela sendiri. */
async function room(settings) {
  const res = await laptop.request.post(`${base}/api/quizzes`, { data: { title: `Masuk ${Date.now()}`, from: 0, settings } });
  if (!res.ok()) throw new Error(`${res.status()} ${await res.text()}`);
  const { id } = await res.json(), host = await laptop.newPage();
  made.push(id);
  watch(host, 'host');
  await host.goto(`${base}/host?kuis=${id}`);
  await host.getByRole('button', { name: 'Buka ruang tunggu' }).click();
  return { id, host, code: (await host.locator('p.text-8xl').innerText()).replace(/\D/g, '') };
}
async function phone(code, width = 390, height = 780) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'id-ID' });
  const page = await context.newPage();
  watch(page, 'phone');
  await page.goto(code ? `${base}/?kode=${code}` : base);
  const number = page.locator('#student-id'), press = () => page.getByRole('button', { name: 'Masuk', exact: true }).click();
  return {
    page, number, press,
    name: async (name, code) => { if (code) await page.getByLabel('Kode').fill(code); await page.getByLabel('Nama panggilan').fill(name); await press(); },
    asked: () => number.waitFor(),
    change: () => page.getByRole('button', { name: 'Ubah nama atau kode' }).click(),
    inside: (name) => page.getByText(`Halo, ${name}`).waitFor(),
    /** Isian yang aktif, dan semua keterangan yang dibacakan bersamanya. */
    focus: () => page.evaluate(() => { const e = document.activeElement; return [e.id, e.getAttribute('aria-invalid'), (e.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' | ')]; }),
    error: () => page.getByRole('alert').innerText(),
    storage: () => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href])),
    shot: async (name) => { await page.waitForTimeout(350); await page.screenshot({ path: join(out, `masuk-${name}.png`) }); },
    close: () => context.close(),
  };
}
async function run(name, work) {
  console.log(`-- ${name}`);
  try { await work(); } catch (e) { problems.push(`${name}: ${e.message.split('\n')[0]}`); console.log('FAIL', name, e.message.split('\n').slice(0, 6).join('\n')); }
}
const secret = '00RAHASIA', hint = 'Misalnya NIM atau nomor induk siswa', own = 'Disimpan untuk pengajar. Tidak tampil di layar kelas atau di HP peserta lain.';

await run('Mati', async () => {
  const { code, host } = await room({}), p = await phone();
  await p.name('Rani', '000000');
  is('a wrong code is said at the code', [await p.error(), (await p.focus()).slice(0, 2)], ['Kode ini tidak ditemukan. Periksa lagi angka di layar kelas.', ['code', 'true']]);
  await p.name('Rani', code);
  await p.inside('Rani');
  is('nobody asks for a number', p.page.sent.some((m) => 'student_id' in m), false);
  await p.close(); await host.close();
});

await run('Boleh kosong', async () => {
  const { code, host } = await room({ 'join.student_id': 'optional' }), p = await phone(code);
  await p.name('Rani');
  await p.asked();
  is('a second step asks for it', [await p.page.getByRole('heading').innerText(), await p.page.getByText(`Rani, kode ${code.slice(0, 3)}\u00a0${code.slice(3)}`).isVisible()], ['Satu isian lagi', true]);
  is('the field has the focus and its hints, and no error', await p.focus(), ['student-id', 'false', `${hint} | ${own}`]);
  is('it is called by the name from the host', await p.page.getByRole('textbox', { name: 'Nomor ID (boleh dikosongkan)' }).count(), 1);
  is('the player has no seat yet', await host.getByText('0 peserta').isVisible());
  await p.shot('boleh-kosong');
  await p.press();
  await p.inside('Rani');
  is('an empty one is accepted', p.page.sent.filter((m) => m.type === 'join').map((m) => m.student_id), [undefined, '']);
  const q = await phone(code);
  await q.name('Bima');
  await q.asked();
  await q.number.fill(secret);
  await q.page.keyboard.press('Enter');
  await q.inside('Bima');
  await host.getByText('2 peserta').waitFor();
  await q.page.reload();
  await q.inside('Bima');
  is('a reload returns to the seat without asking', q.page.sent.at(-1).student_id ?? null, null);
  is('the phone does not keep the number', /RAHASIA/.test(await q.storage()), false);
  await p.close(); await q.close(); await host.close();
});

await run('Wajib', async () => {
  const { id, code, host } = await room({ 'join.student_id': 'required', 'join.student_id_label': 'NIM', 'join.student_id_hint': '' }), p = await phone(code);
  await p.name('Rani');
  await p.asked();
  is('without a hint', [await p.page.getByRole('textbox', { name: 'NIM', exact: true }).count(), (await p.focus())[2]], [1, own]);
  await p.press();
  is('empty is refused, beside the field', [await p.error(), await p.focus()], ['Isi NIM dulu supaya bisa masuk.', ['student-id', 'true', `Isi NIM dulu supaya bisa masuk. | ${own}`]]);
  await p.shot('wajib-kosong');
  const before = p.page.sent.length;
  await p.number.fill('\u200b');
  await p.press();
  await p.page.waitForTimeout(500);
  is('also when nothing in it can be seen, and the phone says so by itself', [await p.error(), p.page.sent.length - before], ['Isi NIM dulu supaya bisa masuk.', 0]);
  await p.number.fill('1'.repeat(41));
  await p.press();
  is('too long is not cut off, but said', [await p.error(), (await p.number.inputValue()).length, p.page.sent.length - before], ['Paling banyak 40 karakter. Periksa lagi yang kamu ketik.', 41, 0]);
  // Lewat "Ubah" HP tidak memeriksanya, jadi server yang menolak.
  await p.change();
  await p.press();
  await p.page.getByRole('alert').waitFor();
  is('the refusal of the server looks the same', [received.some((m) => m.includes('student_id_too_long')), await p.error(), (await p.number.inputValue()).length, (await p.focus()).slice(0, 2)], [true, 'Paling banyak 40 karakter. Periksa lagi yang kamu ketik.', 41, ['student-id', 'true']]);
  const small = await p.page.evaluate(() => [...document.querySelectorAll('button, input, a')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.outerHTML.slice(0, 90)));
  is('targets of 44 px', small, []);

  // Nama diambil orang lain sementara nomornya diketik.
  const q = await phone(code);
  await q.name('rani');
  await q.asked();
  await q.number.fill(`${secret}-2`);
  await q.press();
  await q.inside('rani');
  await p.number.fill(secret);
  await p.press();
  await p.page.getByText('Nama ini sudah dipakai.').waitFor();
  is('a name that is taken meanwhile goes back to the name', (await p.focus()).slice(0, 2), ['nickname', 'true']);
  await p.name('Rani P');
  await p.inside('Rani P');
  is('and the number is not asked for again', p.page.sent.at(-1).student_id, secret);
  is('the phone does not keep the number', /RAHASIA/.test(await p.storage()), false);

  const r = await phone(code);
  await r.name('Rani P');
  is('a name that is taken is said before the number is asked for', [await r.error(), await r.number.count()], ['Nama ini sudah dipakai. Tambahkan inisial, misalnya.', 0]);
  await r.close();

  // Dikeluarkan, lalu orang lain memakai HP yang sama.
  await host.getByRole('button', { name: 'Peserta' }).click();
  await host.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Rani P' }).getByRole('button').click();
  await host.getByRole('button', { name: 'Keluarkan', exact: true }).last().click();
  await p.page.getByText('Pengajar mengeluarkanmu dari kuis ini.').waitFor();
  await p.name('Sari', code);
  await p.asked();
  is('the next one on this phone does not see the number', await p.number.inputValue(), '');
  // Kembali untuk mengubah nama: yang sudah diketik tetap ada.
  await p.number.fill('123');
  await p.page.getByRole('button', { name: 'Ubah nama atau kode' }).click();
  is('going back keeps code and name', [await p.page.getByLabel('Kode').inputValue(), await p.page.getByLabel('Nama panggilan').inputValue(), (await p.focus())[0]], [code, 'Sari', 'nickname']);
  await p.name('Sari D');
  await p.inside('Sari D');
  is('and the number', p.page.sent.at(-1).student_id, '123');
  await q.close(); await p.close();

  // Kuis lain tidak menerima nomor yang diketik untuk kuis ini.
  const other = await room({}), s = await phone(code);
  await s.name('Dimas');
  await s.asked();
  await s.number.fill(secret);
  await s.page.getByRole('button', { name: 'Ubah nama atau kode' }).click();
  await s.name('Dimas', other.code);
  await s.inside('Dimas');
  is('another quiz does not get the number', s.page.sent.at(-1).student_id ?? null, null);
  await s.close(); await other.host.close();

  // Pengajar melihatnya di pengaturan.
  await host.setViewportSize({ width: 1280, height: 1000 });
  await host.goto(`${base}/host?atur=${id}`);
  await host.locator('#more').waitFor();
  is('the setting is among the common ones', await host.locator('[aria-label="Yang sering diubah"] [data-setting="join.student_id"]').count(), 1);
  await host.locator('#more').click();
  const save = async (value) => { await host.locator('[id="s-join.student_id_hint"]').fill(value); await host.waitForTimeout(150); await host.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 }); return (await (await laptop.request.get(`${base}/api/quizzes/${id}/settings`)).json()).values['join.student_id_hint']; };
  is('the hint may be empty', await save(''), '');
  is('and can be changed', await save('Lihat kartu mahasiswamu'), 'Lihat kartu mahasiswamu');
  await host.locator('[id="s-join.student_id_label"]').fill('');
  await host.getByText('Isi dulu teksnya.').waitFor();
  is('the name may not', await host.locator('[id="s-join.student_id_label"]').getAttribute('aria-invalid'), 'true');
  await host.locator('[id="s-join.student_id_label"]').fill('NIM');
  await host.waitForTimeout(150);
  await host.locator('#status', { hasText: 'Tersimpan' }).waitFor({ timeout: 12_000 });
  await host.locator('[data-setting="join.student_id"]').evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 200));
  await host.waitForTimeout(300);
  await host.screenshot({ path: join(out, 'masuk-pengaturan.png') });
  await host.locator('[data-setting="join.student_id_label"]').evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + scrollY - 200));
  await host.waitForTimeout(300);
  await host.screenshot({ path: join(out, 'masuk-pengaturan-lanjutan.png') });
  await host.locator('[id="s-join.student_id"]').selectOption('off');
  is('off, the other two do nothing', await host.getByText('Tidak dipakai selama “Minta nomor ID” diisi “Tidak diminta”.').count(), 2);
  await host.close();
});

await run('Ditolak, lalu orang lain memakai HP yang sama', async () => {
  const { code, host } = await room({ 'join.student_id': 'required' }), p = await phone(code), closed = p.page.getByText('Ruang sudah dikunci.');
  await p.name('Ani');
  await p.asked();
  await host.getByRole('button', { name: 'Kunci ruang' }).click();
  await host.getByRole('button', { name: 'Buka kunci' }).waitFor();
  await p.number.fill(secret);
  await p.press();
  await closed.waitFor();
  const tries = p.page.sent.length;
  await p.press();
  await p.page.waitForTimeout(500);
  await closed.waitFor();
  is('the same player may try again with the number', p.page.sent.slice(tries).map((m) => [m.name, m.student_id]), [['Ani', secret]]);
  await host.getByRole('button', { name: 'Buka kunci' }).click();
  await host.getByRole('button', { name: 'Kunci ruang' }).waitFor();
  await p.name('Budi');
  await p.asked();
  is('another name goes without the number', [p.page.sent.at(-1).name, p.page.sent.at(-1).student_id ?? null], ['Budi', null]);
  is('and does not see it', await p.number.inputValue(), '');
  // Tempelan panjang yang hampir semuanya tidak terlihat: lebih dari yang dibaca server bila dikirim apa adanya.
  const pasted = `12${' '.repeat(2000)}3${'\u200b'.repeat(1000)}`;
  await p.number.fill(pasted);
  await p.press();
  await p.inside('Budi');
  is('a long paste is sent cleaned', p.page.sent.at(-1).student_id, '12 3');
  const q = await phone(code);
  await q.name('Cici');
  await q.asked();
  await q.number.fill(pasted);
  await q.change();
  await q.name('Cici D');
  await q.inside('Cici D');
  is('also after going back', q.page.sent.at(-1).student_id, '12 3');
  await p.close(); await q.close(); await host.close();
});

await run('Teks terpanjang di HP kecil', async () => {
  const { code, host } = await room({ 'join.student_id': 'optional', 'join.student_id_label': 'W'.repeat(40), 'join.student_id_hint': 'Lihat kartu mahasiswamu '.repeat(5).trim() }), p = await phone(code, 320, 568);
  await p.name('W'.repeat(20));
  await p.asked();
  is('no sideways scroll', await p.page.evaluate(() => document.documentElement.scrollWidth), 320);
  await p.shot('panjang');
  await p.close(); await host.close();
});

is('no screen ever received a number', [received.length > 30, received.filter((m) => m.includes('RAHASIA')).length], [true, 0]);
for (const id of made) await laptop.request.fetch(`${base}/api/quizzes/${id}`, { method: 'DELETE' });
await browser.close();
console.log(passed, 'ok');
console.log(problems.length ? 'PROBLEMS\n' + problems.join('\n') : 'ALL GOOD'); process.exit(problems.length ? 1 : 0);
