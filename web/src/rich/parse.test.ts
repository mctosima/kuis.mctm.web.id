import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { definesCommand, render, renderCompact } from './math.ts';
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

test('code behind the opening fence is never lost', () => {
  const block = (text: string) => parse(text).map((p) => (p.kind === 'code' && p.block ? [p.lang, p.code] : p));
  assert.deepEqual(block('```print(1)\nprint(2)\n```'), [['', 'print(1)\nprint(2)']]);
  assert.deepEqual(block('```int x = 5;\nx++;\n```'), [['', 'int x = 5;\nx++;']]);
  assert.deepEqual(block('```c = 5\nc += 1\n```'), [['', 'c = 5\nc += 1']]);
  assert.deepEqual(block('```go func()\nx()\n```'), [['', 'go func()\nx()']]);
  assert.deepEqual(block('```i++\n42\n```'), [['', 'i++\n42']]);
  assert.deepEqual(block('```42\n43\n```'), [['', '42\n43']]);
  assert.deepEqual(block('```Python title\nprint(1)\n```'), [['', 'Python title\nprint(1)']]);
  assert.deepEqual(block('```else\n  x\n```'), [['', 'else\n  x']]);
  assert.deepEqual(block('```BEGIN\nEND\n```'), [['', 'BEGIN\nEND']]);
  assert.deepEqual(block('```x\ny\n```'), [['', 'x\ny']]);
  for (const lang of ['text', 'plain', 'Pseudocode', 'ruby', 'c++', 'C#', ' python ', 'objective-c', 'asp.net']) assert.deepEqual(block(`\`\`\`${lang}\nx\n\`\`\``), [[lang.trim().toLowerCase(), 'x']]);
});

test('long and strange texts are read quickly', () => {
  const start = performance.now();
  for (const bit of ['$', '`', '$$', '`` ` ', '$a ', '$5 a', '```\n', '\\', '$x`', '$1 a b ', '$5/kg', '$5) a ', '`$a``']) parse(bit.repeat(2000));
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
});

test('a formula cannot define commands, because a short definition can freeze every phone', () => {
  const start = performance.now();
  for (const bomb of [`\\def\\a{${'\\frac12'.repeat(200)}}${'\\a'.repeat(280)}`, `\\def\\a{${'x'.repeat(1000)}}${'\\a'.repeat(490)}`, `x\\tag{${'x'.repeat(1000)}}${'\\df@tag'.repeat(140)}`]) {
    assert.ok(bomb.length <= 2100);
    assert.equal(render(bomb, true), null);
    assert.equal(renderCompact(bomb, true), null);
  }
  assert.ok(performance.now() - start < 1000, `${performance.now() - start} ms`);
  for (const how of ['\\def\\a{1}', '\\gdef\\a{1}', '\\edef\\a{1}', '\\xdef\\a{1}', '\\let\\a=1', '\\let \\a 1', '\\futurelet\\a 1 2', '\\global\\def\\a{1}', '\\long\\def\\a{1}', '\\newcommand{\\a}{1}', '\\newcommand\\a{1}', '\\renewcommand{\\a}{1}', '\\providecommand{\\a}{1}',
    '\\\\\\def\\a{1}', '{\\def\\a{1}}', '%\n\\def\\a{1}', '\\verb|x|\\def\\a{1}', '\\verb\\x\\\\def\\a{1}', '\\verb\\x\\%\\verb\n\\def\\a{1}\n', '\\gdef\\df@tag{1}', '\\@firstoftwo{1}{2}']) {
    assert.ok(definesCommand(how), how);
    assert.equal(render(`${how}x`, true), null, how);
  }
  for (const fine of ['\\left(x\\right)', 'a \\leq b', 'a \\longrightarrow b', 'a \\\\let b', 'a \\\\def', 'x \\tag{1}', '\\begin{align}a &= b \\nonumber\\end{align}', 'a@b', '\\verb|x|']) {
    assert.ok(!definesCommand(fine), fine);
    assert.ok(render(fine, true), fine);
  }
  assert.ok(!definesCommand('\\lets') && !definesCommand('\\define'));
  // The largest that a question can hold without definitions is still shown.
  assert.ok(render(`\\begin{pmatrix}${'1&'.repeat(980)}\\end{pmatrix}`, true));
  assert.equal(render(`\\begin{pmatrix}${'1&'.repeat(4000)}\\end{pmatrix}`, true), null);
});

test('a formula that can be shown can also be shown in a list', () => {
  const only = ['x \\tag{1}', '\\begin{align}a &= b \\\\ c &= d \\tag{B}\\end{align}', '\\begin{equation}x\\end{equation}', '\\begin{gather}a \\\\ b\\end{gather}', '\\begin{alignat}{2}a &= b\\end{alignat}', '\\begin{align*}a &= b\\end{align*}'];
  for (const tex of only) assert.equal(render(tex, false), null, `${tex} needs no exception anymore`);
  const displayed = cases.flatMap((c) => c.math).filter((m) => m.display).map((m) => m.tex);
  for (const tex of [...only, ...displayed, 'x^2', '50%']) {
    assert.deepEqual(brokenMath(`$$${tex}$$`, render), [], tex);
    assert.ok(renderCompact(tex, true)?.startsWith('<span class="katex">'), tex);
  }
  // What is broken in a question is broken in the list too.
  assert.equal(renderCompact('\\frac{1', true), null);
  assert.equal(renderCompact('x \\tag{1}', false), null);
});

test('a percent sign is a percent sign, not a comment', () => {
  const shown = (tex: string) => render(tex, false)!.replace(/<annotation.*?<\/annotation>/s, '').replace(/<[^>]+>/g, '');
  assert.match(shown('50%'), /50%/);
  assert.match(shown('20% \\times 50 = 10'), /20%.*50.*=.*10/);
  assert.equal(shown('50\\%'), shown('50%'));
  assert.match(shown('a \\\\% b'), /%.*b/); // a line break and then a percent sign
  assert.deepEqual(brokenMath('$50%$ dan $20% \\times$ dan $5% \\frac{1$', render), ['$5% \\frac{1$']);
});

test('broken formulas are listed as they were written', () => {
  assert.deepEqual(brokenMath('$x$, $\\frac{1$, $$\\a{$$, `$\\b$`, $5', render), ['$\\frac{1$', '$$\\a{$$']);
});
