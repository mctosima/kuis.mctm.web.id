import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { load } from './code.ts';
import { language, languages } from './languages.ts';
import { lazy } from './lazy.ts';

test('loads once, when asked, and tells who waits', async () => {
  let loads = 0;
  let told = 0;
  const item = lazy(async () => ++loads);
  item.subscribe(() => told++);
  assert.equal(loads, 0);
  item.start();
  item.start();
  assert.equal(item.get(), null);
  await sleep(1);
  assert.deepEqual([item.get(), loads, told], [1, 1, 1]);
  assert.ok(item.arrived() <= performance.now());
});

test('tries again after a failure, but not forever', async () => {
  let loads = 0;
  const later = lazy(async () => (++loads < 3 ? Promise.reject(new Error('offline')) : 'ada'), [1, 1, 1]);
  later.start();
  await sleep(50);
  assert.deepEqual([later.get(), loads], ['ada', 3]);

  let asked = 0;
  const never = lazy(() => (asked++, Promise.reject(new Error('gone'))), [1, 1]);
  never.start();
  await sleep(50);
  assert.deepEqual([never.get(), asked], [null, 3]);
});

test('knows languages by their usual names', () => {
  assert.deepEqual(['python', 'py', 'c++', 'c#', 'js', 'golang', 'delphi', '', ' ', 'brainfuck', 'toString'].map(language), ['python', 'python', 'cpp', 'csharp', 'javascript', 'go', 'pascal', null, null, null, null]);
});

test('every language works without WebAssembly and keeps the code as it is', async () => {
  const code = 'int x = 1; // "a" <b>\n\n  if (x) { f(\'y\') }\n# z';
  for (const lang of languages) {
    const lines = (await load(lang))(code);
    assert.equal(lines.map((line) => line.map((t) => t.text).join('')).join('\n'), code, lang);
    for (const { color } of lines.flat()) assert.match(color ?? '', /^(|var\(--code-[a-z-]+\))$/, lang);
  }
  const names = (await load('python'))('def f(): return "a"')[0].map((t) => t.color);
  assert.ok(names.includes('var(--code-token-keyword)') && names.some((c) => c?.startsWith('var(--code-token-string')));
});
