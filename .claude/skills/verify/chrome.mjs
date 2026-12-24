// Mencari Chrome di Mac dan Linux: CHROMIUM, lalu unduhan Playwright terbaru, lalu Chrome yang terpasang.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const nomor = (d) => Number(d.split('-')[1]);

export function chrome() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright')];
  for (const root of roots) {
    if (!root || !existsSync(root)) continue;
    for (const d of readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort((a, b) => nomor(b) - nomor(a)))
      for (const rel of ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
        'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-linux64/chrome', 'chrome-linux/chrome'])
        if (existsSync(join(root, d, rel))) return join(root, d, rel);
  }
  for (const p of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'])
    if (existsSync(p)) return p;
  throw new Error('Chrome tidak ditemukan. Coba: npx playwright install chromium, atau isi CHROMIUM=/lokasi/chrome');
}

/** Chrome menolak berjalan sebagai root dengan sandbox, misalnya di kontainer cloud. */
export const argumen = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
