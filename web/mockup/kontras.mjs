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

import { execFileSync } from 'node:child_process';
const lum = ([r, g, b]) => { const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
let worst = {}; let count = 0;
for (const dark of [false, true]) for (const L of ['c']) for (const [state, w, q] of ['normal','draft','conflict','offline','login','blocked','empty'].flatMap((x) => [[x, 1280], [x, 820], [x, 390], [x, 360], ...(x === 'empty' ? [] : [[x, 1280, 2], [x, 390, 2], [x, 360, 0]])])) {
  const t = await page(state, w, L, dark); const H = w < 700 ? 780 : 860;
  if (q !== undefined) await t.clickAt(`document.querySelectorAll('ol button')[${q}]`);
  if (state === 'conflict' && w > 700) await t.click('Hapus pilihan A');
  await t.k('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  await t.k('Emulation.setDeviceMetricsOverride', { width: w, height: H, deviceScaleFactor: 1, mobile: w < 700 });
  for (const at of [0, 250, 500, 99999]) { await t.js(`scrollTo(0,${at})`); await sleep(120);
  const items = await t.js(`(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const rgb=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data]};const out=[];
   const add=(e,rects,text,col)=>{if(e.closest('[role=region]')||e.closest('.sr-only')||e.closest('[aria-disabled=true]')||!e.checkVisibility({visibilityProperty:true}))return;const cl=e.closest('.line-clamp-2')?.getBoundingClientRect();for(const r of rects)if(r.y>=64&&r.bottom<=innerHeight&&(p=>p&&(e.contains(p)||p.contains(e)&&!p.matches('svg')))(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))&&(!cl||r.bottom<=cl.bottom+2)&&r.width>3&&r.height>3)out.push({text:text.trim().slice(0,30),col:rgb(col),x:r.x,y:r.y,w:r.width,h:r.height,size:parseFloat(getComputedStyle(e).fontSize),bold:+getComputedStyle(e).fontWeight>=700})};
   const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){if(!n.data.trim()||['TEXTAREA','SCRIPT','STYLE','OPTION'].includes(n.parentElement.tagName))continue;const r=document.createRange();r.selectNodeContents(n);add(n.parentElement,r.getClientRects(),n.data,getComputedStyle(n.parentElement).color)}
   for(const e of document.querySelectorAll('textarea'))add(e,[e.getBoundingClientRect()],e.value||e.placeholder,getComputedStyle(e,e.value?null:'::placeholder').color);
   for(const e of document.querySelectorAll('svg.lucide'))add(e,[e.getBoundingClientRect()],'ikon '+e.getAttribute('class').split(' ')[1],getComputedStyle(e).color);return out})()`);
  await t.shot('kontras'); const raw = execFileSync('magick', [out + 'kontras.png', '-depth', '8', 'rgb:-'], { maxBuffer: 1e9 });
  for (const i of items) { const seen = new Map(); for (let y = Math.max(0, Math.round(i.y)); y < Math.min(H, i.y + i.h); y++) for (let x = Math.max(0, Math.round(i.x)); x < Math.min(w, i.x + i.w); x++) { const o = (y * w + x) * 3, k = raw[o] + ',' + raw[o + 1] + ',' + raw[o + 2]; seen.set(k, (seen.get(k) || 0) + 1); }
    const all = [...seen.values()].reduce((m, n) => m + n, 0), near = (k) => k.split(',').every((v, q) => Math.abs(v - i.col[q]) < 12); const bgs = [...seen].filter(([k, n]) => !near(k) && (i.text.startsWith('ikon ') ? n === Math.max(...[...seen].filter(([k2]) => !near(k2)).map((x) => x[1])) : n > all * 0.08)); if (!bgs.length) continue; count++; const [r, ...bg] = bgs.map(([k]) => [ratio(i.col, k.split(',').map(Number)), k]).sort((m, n) => m[0] - n[0])[0]; const key = L + (dark ? ' gelap' : ' terang'); const need = i.text.startsWith('ikon ') ? 3 : 4.5;
    if (!i.text.startsWith('ikon ')) worst[key] = Math.min(worst[key] ?? 99, r); if (r < need) console.log(key, state, w, r.toFixed(2), i.text, i.col.slice(0, 3).join(), bg[0], 'gulir', at); }
  } await t.k('Page.close');
}
console.log(count, 'measured; lowest text contrast', Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, +v.toFixed(2)]))); p.kill('SIGKILL'); await sleep(300); rmSync(prof, { recursive: true, force: true }); process.exit();
