// Drives the mockup with real key presses, clicks and touches.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { chrome } from '../../.claude/skills/verify/chrome.mjs';
const base = 'http://127.0.0.1:4180/', out = import.meta.dirname + '/shots/';
const prof = mkdtempSync(tmpdir() + '/coba-');
const p = spawn(chrome(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const addr = await new Promise((ok) => { let t = ''; p.stderr.on('data', (d) => { t += d; const m = t.match(/listening on (ws:\S+)/); if (m) ok(m[1]); }); });
const ws = new WebSocket(addr); await new Promise((r) => (ws.onopen = r));
let n = 0; const wait = new Map(); const errors = []; let dialogs = [];
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { wait.get(m.id)(m); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value).join(' ')); else if (m.method === 'Page.javascriptDialogOpening') { dialogs.push(m.params.type); send('Page.handleJavaScriptDialog', { accept: true }, m.sessionId); } };
const send = (method, params = {}, sessionId) => new Promise((ok) => { wait.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const is = (name, got, want = true) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };
async function page(state, width, look = 'c', dark) {
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const k = (m, q) => send(m, q, sessionId);
  await k('Page.enable'); await k('Runtime.enable');
  const phone = width < 700;
  await k('Emulation.setDeviceMetricsOverride', { width, height: phone ? 780 : 860, deviceScaleFactor: phone ? 2 : 1, mobile: phone });
  if (phone) await k('Emulation.setTouchEmulationEnabled', { enabled: true });
  if (dark) await k('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await k('Page.navigate', { url: `${base}?keadaan=${state}` }); await sleep(700);
  const js = async (e) => { const r = await k('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(e + r.result.exceptionDetails.exception.description); return r.result.result.value; };
  const find = (label) => `[...document.querySelectorAll('button,a,label,summary')].find(e=>e.checkVisibility()&&(e.getAttribute('aria-label')||e.textContent).trim()===${JSON.stringify(label)})`;
  const at = async (e) => { const b = JSON.parse(await js(`(()=>{const e=${e};if(!e)return 'null';e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2})})()`)); if (!b) throw new Error('not found ' + e); return b; };
  const clickAt = async (e) => { const { x, y } = await at(e); for (const type of ['mousePressed', 'mouseReleased']) await k('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await sleep(120); };
  const key = async (key, code, vk, modifiers = 0, text) => { await k('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers, text }); await k('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers }); await sleep(80); };
  return { k, js, clickAt, at, key,
    click: (l) => clickAt(find(l)), has: (t) => js(`document.body.innerText.includes(${JSON.stringify(t)})`),
    type: (text) => k('Input.insertText', { text }).then(() => sleep(60)),
    focus: () => js(`document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.textContent`),
    log: () => js(`window.server.log.map(e=>Math.round(e.at))`), sent: () => js(`(window.server.log.at(-1)||{}).content`), status: () => js(`[...document.querySelectorAll('header')].at(-1).innerText.split('\\n').at(-1).trim()`),
    checked: () => js(`(()=>{const e=document.querySelector('[name=q-correct]:checked');return e?document.getElementById(e.id.replace('correct','option')).value:null})()`),
    rows: () => js(`[...document.querySelectorAll('ol .line-clamp-2')].map(e=>e.textContent.slice(0,14))`),
    shot: async (name) => { const r = await k('Page.captureScreenshot', { format: 'png' }); writeFileSync(out + name + '.png', Buffer.from(r.result.data, 'base64')); } };
}

const mine = 'misalnya kalau pivot selalu data terkecil';
try {
  for (const L of ['c']) {
    console.log('--', L);
    let t = await page('normal', 1280, L);
    is('nothing sent without a change', await t.log(), []); is('status', await t.status(), 'Tersimpan');
    await t.click('Hapus pilihan A');
    is('option before: same one correct', await t.checked(), 'O(n log n)'); is('focus on undo', await t.focus(), 'undo');
    await t.click('Hapus pilihan A'); is('correct removed: none marked', await t.checked(), null);
    is('asks for a new one', await t.has('Jawaban yang tadi benar sudah dihapus.')); await t.shot(`${L}-1280-jawaban-dihapus`);
    await sleep(6500); is('saved as draft with correct 0', JSON.parse(await t.sent())[0].correct, 0); is('hidden settings are sent', JSON.parse(await t.sent())[1].settings, { time_limit: 20 });
    is('status after', await t.status(), 'Tersimpan');
    await t.click('Kembalikan'); is('undo after saving: mark back', await t.checked(), 'O(n log n)'); await t.click('Kembalikan');
    is('second undo: all four', await t.js(`[...document.querySelectorAll('textarea[id^=q-option-]')].map(e=>e.value)`), ['O(n²)', 'O(n log n)', 'O(log n)', 'O(n)']);
    await t.js(`document.getElementById('q-title').focus()`); await t.key('Tab', 'Tab', 9); await t.key('Tab', 'Tab', 9);
    await t.key('Enter', 'Enter', 13, 0, '\r'); await t.key('Enter', 'Enter', 13, 0, '\r');
    is('keyboard: two down', (await t.rows())[2], 'Berapa komplek'); is('focus stays', await t.focus(), 'Geser soal ini ke bawah');
    const grip = (i) => `document.querySelectorAll('ol > li > span[aria-hidden]')[${i}]`;
    const box = async (i) => JSON.parse(await t.js(`JSON.stringify((r=>({x:r.x+20,y:r.y+r.height/2}))(${grip(i)}.getBoundingClientRect()))`));
    await t.js(`${grip(4)}.scrollIntoView({block:'nearest'})`); const a = await box(4), b = await box(1);
    await t.k('Input.dispatchMouseEvent', { type: 'mousePressed', ...a, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 5; i++) await t.k('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y + ((b.y - 12 - a.y) * i) / 5, button: 'left', buttons: 1 }), await sleep(40);
    await t.shot(`${L}-1280-seret`); await t.k('Input.dispatchMouseEvent', { type: 'mouseReleased', x: a.x, y: b.y - 12, button: 'left' }); await sleep(100);
    is('mouse drag 5 to 2', (await t.rows())[1], 'Dua program pu');
    await t.click('Benar atau salah'); is('true/false', await t.checked(), null); await t.shot(`${L}-1280-benar-salah`); await t.click('Pilihan ganda'); is('type back', await t.checked(), 'O(n log n)');
    await t.click('Hapus soal ini'); is('question gone', (await t.rows()).length, 5); await t.shot(`${L}-1280-soal-dihapus`);
    await sleep(6000); await t.key('Enter', 'Enter', 13, 0, '\r'); is('undo by keyboard after saving', (await t.rows())[3], 'Berapa komplek');
    await t.click('Tambah soal'); is('new question focused', await t.focus(), 'q-text'); is('not blamed', await t.has('belum ditulis'), false);
    await sleep(6000); is('untouched new question is not sent', JSON.parse(await t.sent()).length, 6); await t.shot(`${L}-1280-soal-baru`);
    // leaving saves first
    await t.type('Terakhir'); await t.click('Kuis saya'); await sleep(6500); is('leaving waits for the save', await t.js(`document.querySelector('h1').textContent`), 'Kuis saya');

    t = await page('conflict', 390, L); await t.shot(`${L}-390-konflik`); await sleep(3000); is('conflict: no saves', await t.log(), []);
    await t.clickAt(`document.querySelector('ol button')`); await t.click('Buka versi terbaru'); is('asks first', await t.has('Buang perubahanku')); await t.click('Batal');
    await t.click('Simpan sebagai kuis baru'); await sleep(1500); is('saved as new', [await t.status(), await t.js(`document.getElementById('q-explanation').value.includes('${mine}')`)], ['Tersimpan', true]);
    t = await page('login', 390, L); await sleep(2500); is('login: no saves', await t.log(), []); await t.click('Kuis saya'); await sleep(200); is('leaving warns', await t.has('Kalau keluar sekarang')); await t.click('Tetap di sini'); await t.click('Lanjutkan menyimpan'); await sleep(1200); is('login resolved', await t.status(), 'Tersimpan');
    t = await page('blocked', 390, L); await t.click('Perbaiki soal 3'); await sleep(150); is('goes to the field', await t.focus(), 'q-explanation'); await t.shot(`${L}-390-terlalu-panjang`);
    await sleep(2500); is('too long: nothing sent', await t.log(), []);
    await t.js(`(()=>{const e=document.getElementById('q-explanation');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Pendek');e.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(3300); is('saves again by itself', await t.status(), 'Tersimpan');
    t = await page('draft', 360, L); await t.clickAt(`document.querySelectorAll('ol button')[4]`); is('no sideways scroll', await t.js('document.documentElement.scrollWidth'), 360);
    is('targets >= 44px', await t.js(`[...document.querySelectorAll('main button,header button,header a,main label:has(input)')].filter(e=>e.checkVisibility()).filter(e=>{const r=e.getBoundingClientRect();return r.height<43.5||r.width<43.5}).map(e=>e.outerHTML.slice(0,80))`), []);
    await t.js('history.back()'); await sleep(250); is('phone back', await t.js(`document.querySelector('nav').checkVisibility()`));
    const g = await t.at(grip(0)), h = JSON.parse(await t.js(`JSON.stringify((r=>({y:r.bottom-5}))(${grip(1)}.getBoundingClientRect()))`));
    await t.k('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [g] });
    for (let i = 1; i <= 5; i++) await t.k('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: g.x, y: g.y + ((h.y - g.y) * i) / 5 }] }), await sleep(60);
    await t.k('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(100); is('touch drag', (await t.rows())[0], 'Binary search ');
  }
  console.log('-- timing');
  let t = await page('normal', 1280, 'c'); await t.js(`document.getElementById('q-text').focus()`);
  for (let i = 0; i < 12; i++) { await t.type('x'); await sleep(250); } is('typing: nothing sent yet', await t.log(), []);
  await sleep(2100); is('one save after the pause', (await t.log()).length, 1); await t.type('y'); await sleep(900); is('typing during a save is kept as unsaved', await t.status(), 'Menyimpan…');
  await sleep(5500); let l = await t.log(); is('latest text sent next, 5 s apart', [l.length, l[1] - l[0] >= 4990, JSON.parse(await t.sent())[0].text.includes('xy')], [2, true, true]);
  dialogs = []; await t.type('z'); await t.k('Page.navigate', { url: base + '?keadaan=offline' }); await sleep(800); is('closing while unsaved warns', dialogs, ['beforeunload']);
  await t.shot('c-1280-offline'); await sleep(16500); l = await t.log(); is('offline: retried by itself', [await t.status(), l.length], ['Tersimpan', 2]); console.log('   gaps', l.map((x, i) => (i ? x - l[i - 1] : 0)));
  dialogs = []; await t.k('Page.navigate', { url: base + '?keadaan=list' }); await sleep(700); is('closing when saved does not warn', dialogs, []);
  await t.click('Buat kuis'); await t.type('Kuis Graf'); await t.key('Enter', 'Enter', 13, 0, '\r'); await sleep(300); is('new quiz opens the editor', await t.js(`document.querySelector('h1').textContent`), 'Kuis Graf');
  await t.click('Tulis soal pertama'); is('first question', await t.focus(), 'q-text');
   
} catch (e) { fail++; console.log(e); }
is('no errors in the console', errors, []);
console.log(pass, 'ok', fail, 'fail'); p.kill('SIGKILL'); await sleep(300); rmSync(prof, { recursive: true, force: true }); process.exit();
