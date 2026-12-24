#!/usr/bin/env node
// Memeriksa halaman di layar ponsel dan desktop, lalu menyimpan tangkapan layarnya. Tanpa dependensi (Node 22+, Chrome).
//   node cek-layar.mjs <url> [url ...] [--out DIR] [--lebar 360,390,1280] [--gelap] [--tunggu MS]
//                      [--cookie nama=nilai] [--simpan kunci=nilai] [--jalankan "kode JS"]
// --cookie dan --simpan (localStorage) dipasang sebelum halaman dibuka, mis. untuk sesi login uji.
// --jalankan dijalankan sesudah halaman dimuat, mis. untuk membuka panel; boleh memakai await.
// Yang dicari: status bukan 2xx/3xx, galat konsol, permintaan gagal, gambar rusak, gulir mendatar, tombol yang tertutup
// elemen lain, muat lambat. Keluar 1 bila ada temuan. Lolos di sini belum berarti rapi: tangkapan layarnya tetap dilihat.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { argumen, chrome } from './chrome.mjs';

const urls = [], cookies = [], simpan = [];
const o = { out: '', lebar: '360,390,1280', tunggu: 800, gelap: false, jalankan: '' };
for (let a = process.argv.slice(2), i = 0; i < a.length; i++) {
  if (a[i] === '--gelap') o.gelap = true;
  else if (a[i] === '--cookie') cookies.push(a[++i]);
  else if (a[i] === '--simpan') simpan.push(a[++i]);
  else if (a[i].startsWith('--') && a[i].slice(2) in o) o[a[i].slice(2)] = a[++i];
  else if (/^https?:/.test(a[i])) urls.push(a[i]);
  else { console.error(`Argumen tidak dikenal: ${a[i]}`); process.exit(2); }
}
if (!urls.length) { console.error('Pakai: node cek-layar.mjs <url> [url ...] [--out DIR] [--gelap]'); process.exit(2); }
const out = o.out || mkdtempSync(join(tmpdir(), 'cek-layar-'));
mkdirSync(out, { recursive: true });

const jeda = (ms) => new Promise((r) => setTimeout(r, ms));
const batas = (p, ms, apa) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${apa} lebih dari ${ms / 1000} detik`)), ms); })]).finally(() => clearTimeout(t));
};
const profil = mkdtempSync(join(tmpdir(), 'cek-layar-profil-'));
const proses = spawn(chrome(), [...argumen, '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profil}`, '--no-first-run',
  '--no-default-browser-check', '--mute-audio', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const beres = () => { proses.kill('SIGKILL'); try { rmSync(profil, { recursive: true, force: true, maxRetries: 5 }); } catch {} };
process.on('exit', beres);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));

const alamat = await batas(new Promise((ok, no) => {
  let teks = '';
  proses.stderr.on('data', (d) => { teks += d; const m = teks.match(/DevTools listening on (ws:\S+)/); if (m) ok(m[1]); });
  proses.on('error', no);
  proses.on('exit', (k) => no(new Error(`Chrome berhenti (${k}): ${teks.slice(-400)}`)));
}), 20000, 'Menyalakan Chrome');
const ws = new WebSocket(alamat);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let nomor = 0;
const tunggu = new Map(), pendengar = new Map();
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) { const p = tunggu.get(m.id); tunggu.delete(m.id); m.error ? p.no(new Error(m.error.message)) : p.ok(m.result); }
  else pendengar.get(m.sessionId)?.(m.method, m.params);
};
const kirim = (method, params = {}, sessionId) => batas(new Promise((ok, no) => {
  tunggu.set(++nomor, { ok, no });
  ws.send(JSON.stringify({ id: nomor, method, params, sessionId }));
}), 30000, method);

// Berjalan di dalam halaman.
const periksa = async () => {
  const nama = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/)[0]}` : ''} "${(e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
  const tampak = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const hasil = [], lebar = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > lebar + 1) {
    const terpotong = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; };
    const lebih = [...document.body.querySelectorAll('*')].filter((e) => tampak(e) && e.getBoundingClientRect().right > lebar + 1 && !terpotong(e));
    hasil.push(`gulir mendatar: isi ${document.documentElement.scrollWidth}px di layar ${lebar}px; penyebab: ${lebih.slice(-3).map(nama).join(', ') || 'tidak diketahui'}`);
  }
  const rusak = [...document.images].filter((i) => i.complete && !i.naturalWidth && i.currentSrc && tampak(i));
  if (rusak.length) hasil.push(`gambar rusak: ${rusak.slice(0, 3).map((i) => i.currentSrc.slice(-70)).join(', ')}`);
  // Tombol yang tertutup elemen lain ketika digulir ke tengah layar atau ke ujung bawah halaman.
  const tertutup = new Map(); // penutup → tombol di bawahnya
  const cek = (e) => {
    const k = e.getBoundingClientRect(), x = k.left + k.width / 2, y = k.top + k.height / 2;
    if (k.width < 2 || k.height < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return;
    const atas = document.elementFromPoint(x, y);
    const label = e.closest('label') || (e.id && document.querySelector(`label[for="${CSS.escape(e.id)}"]`));
    if (atas && !e.contains(atas) && !atas.contains(e) && !(label && label.contains(atas))) return atas;
  };
  const kendali = [...document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,[role=button]')]
    .filter((e) => tampak(e) && !e.closest('[inert],[aria-hidden=true],.sr-only') && getComputedStyle(e).pointerEvents !== 'none').slice(0, 250);
  const dialog = document.querySelector('dialog[open],[role=dialog][aria-modal=true]');
  const awal = scrollY;
  scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 200));
  for (const e of kendali) {
    if (dialog && !dialog.contains(e)) continue;
    const oleh = cek(e);
    if (!oleh) continue;
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    const lagi = cek(e); // masih tertutup sesudah digulir ke tengah = tidak bisa ditekan
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    if (!lagi) continue;
    let penutup = lagi;
    for (let p = lagi; p && p !== document.body; p = p.parentElement) if (/fixed|sticky|absolute/.test(getComputedStyle(p).position)) penutup = p;
    tertutup.set(nama(penutup), [...(tertutup.get(nama(penutup)) || []), nama(e)]);
  }
  scrollTo({ top: awal, behavior: 'instant' });
  for (const [oleh, e] of tertutup) hasil.push(`${e.length} tombol tidak bisa ditekan, tertutup ${oleh}: ${e.slice(0, 3).join(', ')}`);
  return { hasil, judul: document.title, teks: document.body.innerText.trim().length, tinggi: document.documentElement.scrollHeight };
};

async function buka(url, lebar) {
  const ponsel = lebar < 700, tinggi = ponsel ? 780 : 860, temuan = [];
  const { browserContextId } = await kirim('Target.createBrowserContext');
  const { targetId } = await kirim('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await kirim('Target.attachToTarget', { targetId, flatten: true });
  const k = (m, p) => kirim(m, p, sessionId);
  const alamatMinta = new Map();
  let status = 0, muat;
  const dimuat = new Promise((r) => { muat = r; });
  const catat = (t) => temuan.includes(t) || temuan.push(t);
  pendengar.set(sessionId, (m, p) => {
    if (m === 'Page.loadEventFired') muat();
    if (m === 'Runtime.exceptionThrown') catat(`galat JS: ${(p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n')[0].slice(0, 200)}`);
    if (m === 'Runtime.consoleAPICalled' && p.type === 'error') catat(`galat konsol: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ').split('\n')[0].slice(0, 200)}`);
    if (m === 'Network.requestWillBeSent') alamatMinta.set(p.requestId, p.request.url);
    if (m === 'Network.responseReceived') {
      if (p.type === 'Document' && !status) status = p.response.status;
      else if (p.response.status === 401 && !cookies.length && !simpan.length) return; // wajar bila belum masuk
      else if (p.response.status >= 400 && !p.response.url.endsWith('/favicon.ico')) catat(`permintaan ${p.response.status}: ${p.response.url.slice(0, 120)}`);
    }
    if (m === 'Network.loadingFailed' && !p.canceled && !/cloudflareinsights/.test(alamatMinta.get(p.requestId))) catat(`permintaan gagal (${p.errorText}): ${(alamatMinta.get(p.requestId) || '').slice(0, 120)}`);
  });
  try {
    await Promise.all([k('Page.enable'), k('Runtime.enable'), k('Network.enable')]);
    await k('Emulation.setDeviceMetricsOverride', { width: lebar, height: tinggi, deviceScaleFactor: ponsel ? 2 : 1, mobile: ponsel });
    if (ponsel) await k('Emulation.setTouchEmulationEnabled', { enabled: true });
    await k('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: o.gelap ? 'dark' : 'light' }] });
    for (const c of cookies) await k('Network.setCookie', { name: c.split('=')[0], value: c.slice(c.indexOf('=') + 1), url });
    if (simpan.length) await k('Page.addScriptToEvaluateOnNewDocument', { source: simpan.map((s) => `localStorage.setItem(${JSON.stringify(s.split('=')[0])}, ${JSON.stringify(s.slice(s.indexOf('=') + 1))});`).join('') });
    const mulai = Date.now();
    const { errorText } = await k('Page.navigate', { url });
    if (errorText) throw new Error(`tidak bisa dibuka (${errorText}). Servernya menyala?`);
    await batas(dimuat, 25000, 'Memuat halaman');
    const lama = Date.now() - mulai;
    await jeda(Number(o.tunggu));
    if (o.jalankan) {
      const r = await k('Runtime.evaluate', { expression: `(async () => { ${o.jalankan} })()`, awaitPromise: true });
      if (r.exceptionDetails) catat(`--jalankan gagal: ${(r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]}`);
      await jeda(Number(o.tunggu));
    }
    const r = await k('Runtime.evaluate', { expression: `(${periksa})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    const h = r.result.value;
    if (status >= 400) temuan.unshift(`status ${status}`);
    if (h.teks < 20) catat('halaman hampir kosong');
    if (lama > 4000) catat(`muat lambat: ${(lama / 1000).toFixed(1)} detik`);
    temuan.push(...h.hasil);
    const u = new URL(url), nama = `${(u.host + u.pathname + u.search + u.hash).replace(/[^\w]+/g, '-').replace(/-+$/, '').slice(0, 80)}-${lebar}${o.gelap ? '-gelap' : ''}`;
    const foto = async (akhir, params) => { const { data } = await k('Page.captureScreenshot', { format: 'png', ...params }); writeFileSync(join(out, `${nama}${akhir}.png`), Buffer.from(data, 'base64')); };
    await foto('', {});
    if (h.tinggi > tinggi * 1.2) await foto('-penuh', { captureBeyondViewport: true, clip: { x: 0, y: 0, width: lebar, height: Math.min(h.tinggi, 6000), scale: ponsel ? 0.5 : 0.6 } });
    return { url, lebar, lama, temuan, foto: `${nama}.png` };
  } catch (e) {
    return { url, lebar, lama: 0, temuan: [e.message, ...temuan], foto: '-' };
  } finally {
    pendengar.delete(sessionId);
    await kirim('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

let gagal = 0;
for (const url of urls) // satu halaman pada satu waktu supaya waktu muatnya wajar; ukuran layarnya bersamaan
  for (const h of await Promise.all(o.lebar.split(',').map((l) => buka(url, Number(l))))) {
    console.log(`${h.temuan.length ? 'PERIKSA' : 'ok     '} ${h.lebar}px ${h.url} (${(h.lama / 1000).toFixed(1)} dtk) ${h.foto}`);
    for (const t of h.temuan) console.log(`          - ${t}`);
    gagal += h.temuan.length;
  }
console.log(`\nTangkapan layar: ${out}`);
process.exit(gagal ? 1 : 0);
