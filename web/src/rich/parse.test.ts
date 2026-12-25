import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { render } from './math.ts';
import { brokenMath, parse, width } from './parse.ts';

// The server reads the same cases, to be sure that it never misses a quiz with math or code.
const cases: { text: string; math: { tex: string; display: boolean }[]; blocks: string[] }[] = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));

test('finds math and code, and leaves money alone', () => {
  for (const { text, math, blocks } of cases) {
    const parts = parse(text);
    assert.deepEqual(parts.flatMap((p) => (p.kind === 'math' ? [{ tex: p.tex, display: p.display }] : [])), math, text);
    assert.deepEqual(parts.flatMap((p) => (p.kind === 'code' && p.block ? [p.lang] : [])), blocks, text);
  }
});

const plain = (text: string) => parse(text).map((p) => (p.kind === 'text' ? p.text : p.kind === 'math' ? p.source : p.code)).join('');

test('what is not math or code stays exactly as written', () => {
  for (const text of ['Harga $5 dan $10', '$$', '$$ $$', '$x belum', '``', '` `', '```python\nbelum', 'a\\b \\n', 'O(n²) <b>&amp;</b>\nbaris dua', '*x* _y_ # z', '$$x$ belum'])
    assert.deepEqual(parse(text), [{ kind: 'text', text }]);
  assert.deepEqual(parse(''), []);
});

test('a dollar with a backslash is a dollar', () => {
  assert.deepEqual(parse('\\$5 dan \\$x\\$'), [{ kind: 'text', text: '$5 dan $x$' }]);
  assert.equal(plain('Beli \\$5, hitung $x$'), 'Beli $5, hitung $x$');
});

test('the source of a formula is kept', () => {
  assert.deepEqual(parse('a $$ x $$ b'), [{ kind: 'text', text: 'a ' }, { kind: 'math', tex: 'x', display: true, source: '$$ x $$' }, { kind: 'text', text: ' b' }]);
});

test('inline code', () => {
  assert.deepEqual(parse('Isi `a $x$ b` ya'), [{ kind: 'text', text: 'Isi ' }, { kind: 'code', code: 'a $x$ b', block: false }, { kind: 'text', text: ' ya' }]);
  assert.deepEqual(parse('`` a`b ``'), [{ kind: 'code', code: 'a`b', block: false }]);
  assert.deepEqual(parse('`` ` ``'), [{ kind: 'code', code: '`', block: false }]);
  assert.deepEqual(parse('` a`'), [{ kind: 'code', code: ' a', block: false }]);
});

test('a code block keeps its lines and indentation', () => {
  assert.deepEqual(parse('X\n```py\n  if a:\n\n    b\n```\nY'), [{ kind: 'text', text: 'X\n' }, { kind: 'code', code: '  if a:\n\n    b', block: true, lang: 'py' }, { kind: 'text', text: '\nY' }]);
  assert.equal(parse('```c\r\nx;\r\n```').length, 1);
});

test('long and strange texts are read quickly', () => {
  const start = performance.now();
  for (const bit of ['$', '`', '$$', '`` ` ', '$a ', '$5 a', '```\n', '\\', '$x`', '$1 a b ', '`$a``']) parse(bit.repeat(2000));
  assert.ok(performance.now() - start < 2000, `${performance.now() - start} ms`);
});

test('the width is about what is seen', () => {
  assert.equal(width(parse('ab $\\frac{a}{b}$')), 6);
  assert.equal(width(parse('ab```c\nlong long\n```')), 2);
});

test('formulas from another person', () => {
  for (const good of ['x^2', '\\frac{1}{2}', '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', '\\text{jika } n \\ge 1', '\\mathbb{R}', 'é']) assert.ok(render(good, false), good);
  for (const bad of ['\\frac{1', '\\tidakada', 'x^', '\\href{javascript:alert(1)}{x}', '\\url{https://a.b}', '\\includegraphics{https://a.b/c.png}', '\\htmlClass{fixed}{x}', '\\htmlStyle{position:fixed}{x}', '\\def\\a{\\a\\a}\\a', '}'])
    assert.equal(render(bad, false), null, bad);
  assert.ok(!render('\\text{<img src=x onerror=alert(1)>}', false)!.includes('<img'));
  // Sizes are capped, and nothing is drawn over its neighbors.
  assert.ok(!/(?:width|height):[1-9]\d{2,}/.test(render('\\rule{500em}{500em}', false)!));
  assert.doesNotMatch(render('\\rlap{x}\\mathllap{y}', false)!, /class="[^"]*[lr]lap/);
  // A definition does not reach the next formula.
  assert.ok(render('\\gdef\\bocor{1}\\bocor', false));
  assert.equal(render('\\bocor', false), null);
});

test('broken formulas are listed as they were written', () => {
  assert.deepEqual(brokenMath('$x$, $\\frac{1$, $$\\a{$$, `$\\b$`, $5', render), ['$\\frac{1$', '$$\\a{$$']);
});
