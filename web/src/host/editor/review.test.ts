import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Found, readAnswer } from './paste.ts';
import type { Question, Rules } from './questions.ts';
import { damage, isReady, isSameText, type Item, join, repair, sort } from './review.ts';

const rules: Rules = {
  limits: { questions: 100, text: 2000, option: 300, explanation: 2000 },
  types: { multiple_choice: { min: 2, max: 6 }, true_false: { min: 2, max: 2 } },
};
const q = (text: string, more: Partial<Question> = {}): Question => ({ type: 'multiple_choice', text, options: ['a', 'b'], correct: 1, explanation: '', ...more });
const item = (number: number, question: Question, more: Partial<Item> = {}): Item => ({ number, q: question, use: true, ...more });
/** As an AI writes it when it forgets to double. */
const undoubled = (text: string) => {
  const answer = readAnswer(`[{"text": "${text}", "options": ["a", "b"], "correct": 1}]`, rules);
  assert.ok(answer.ok);
  return answer.questions[0].q;
};

test('commands that JSON swallowed are found and repaired', () => {
  for (const [tex, commands] of [
    [String.raw`$\frac{1}{2}$`, ['\\frac']], [String.raw`$\theta + \beta \neq \rho$`, ['\\theta', '\\beta', '\\neq', '\\rho']], [String.raw`$\left( x \right)$`, ['\\right']],
    [String.raw`$\neq$ dan $5 \times 3$`, ['\\neq', '\\times']], [String.raw`$\begin{pmatrix} 1 \\ 2 \end{pmatrix}$`, ['\\begin']], [String.raw`$$\nu$$`, ['\\nu']], [String.raw`$x \to \nabla f$`, ['\\to', '\\nabla']],
    [String.raw`$a \ncong b$, $\sum\nolimits_i$`, ['\\ncong', '\\nolimits']], [String.raw`$\textcolor{red}{x} \triangleq {\tt y}$`, ['\\textcolor', '\\triangleq', '\\tt']],
    [String.raw`$a \rightsquigarrow b$ dan \rapaSaja`, ['\\rightsquigarrow', '\\rapaSaja']], [String.raw`$$\frac{1}{2} \\ \frac{3}{4}$$`, ['\\frac']], [String.raw`Harga $5. Jika $x \neq y$`, ['\\neq']],
  ] as const) {
    const hurt = undoubled(tex);
    assert.deepEqual(damage(hurt), commands, tex);
    assert.equal(repair(hurt).text, tex);
    assert.deepEqual(damage(repair(hurt)), []);
  }
});
test('real line breaks and tabs stay, also in code', () => {
  for (const text of [
    'Kode ini:\n```python\nu = 2\n\to = 3\n\text = $x$\nexists = 1\n```', '`a\tan`', 'Dua hal:\ni. satu\nii. dua', '$x$\nmaka', '$a\n= b$', 'Kolom\tnilai', 'Harga $5\nitu murah', 'Perhatikan:\ni. $x > 0$\nii. $y < 0$', 'Diketahui $v=2$ dan\nu = 3', '$x$\ni) satu', 'Jika $a$\nmid = 2 dan $b$', 'baris\r\nu = 3', '`\rkode \fkode`', 'Harga $5\nu = 3 dan $6', '$\\frac{1}{2}$\n$\\neq$',
  ]) assert.deepEqual([damage(q(text)), repair(q(text)).text], [[], text], JSON.stringify(text));
});
test('a repair leaves the line breaks around it alone', () => {
  const text = 'Jika\n```c\nint n;\nu = 1;\n```\nhitung $\frac{1}{2}$\nlalu $a \neq b$';
  assert.equal(repair(q(text)).text, 'Jika\n```c\nint n;\nu = 1;\n```\nhitung $\\frac{1}{2}$\nlalu $a \\neq b$');
  const all = q('x', { options: ['$\theta$', 'b'], explanation: '$\right$' });
  assert.deepEqual([damage(all), repair(all).options, repair(all).explanation], [['\\theta', '\\right'], ['$\\theta$', 'b'], '$\\right$']);
});

test('a guessed question waits until the teacher has checked it', () => {
  assert.deepEqual([true, false].map((guessed) => isReady(item(1, q('x'), { guessed }), rules)), [false, true]);
});

const answer = (...texts: string[]) => ({ questions: texts.map((text, i): Found => ({ number: i + 1, q: q(text, { options: [`${text} a`, 'b'] }) })), lost: [] });
const shown = (items: Item[]) => items.map((one) => [one.number, one.q.text]);
test('the next answer comes behind what is there, with all changes', () => {
  const { items } = join([], answer('1', '2'), [], false);
  items[0] = { ...items[0], q: q('1 diubah') };
  const next = join(items, answer('3', '4'), [], false);
  assert.deepEqual([shown(next.items), next.known, next.replaced], [[[1, '1 diubah'], [2, '2'], [3, '3'], [4, '4']], 0, 0]);
  const third = join(next.items, { ...answer('5'), lost: [{ number: 2, source: 'x' }] }, [], false);
  assert.deepEqual([shown(third.items).length, third.lost], [5, [{ number: 6, source: 'x' }]]);
  assert.deepEqual(shown(join(third.items, answer('7'), third.lost, false).items).at(-1), [7, '7'], 'the number of the lost one is not used again');
});
test('the same question is not repeated: longer text, an earlier answer, and a changed question', () => {
  const { items } = join([], answer('1', '2'), [], false);
  items[0] = { ...items[0], q: q('1 diubah'), use: false };
  for (const again of [true, false]) {
    const next = join(items, answer('1', '2', '3'), [], again);
    assert.deepEqual([shown(next.items), next.items[0].use, next.known, next.replaced], [[[1, '1 diubah'], [2, '2'], [3, '3']], false, 2, 0]);
  }
  assert.deepEqual(shown(join([], answer('1', '1'), [], false).items), [[1, '1'], [2, '1']], 'twice in one answer is twice');
});
test('a corrected text replaces only questions of that text that the teacher left alone', () => {
  const old = join([item(1, q('Mana yang benar?'), { origin: JSON.stringify(q('Mana yang benar?')) })], answer('A', 'B'), [], false).items;
  const fixed = { questions: ['A', 'B'].map((text, i): Found => ({ number: i + 1, q: q(`${text} baru`, { options: [`${text} a`, 'b'] }) })), lost: [] };
  old[1] = { ...old[1], q: q('A diubah') };
  const next = join(old, fixed, [], true);
  assert.deepEqual([shown(next.items), next.known, next.replaced], [[[1, 'Mana yang benar?'], [2, 'A diubah'], [3, 'B baru']], 1, 1]);
  assert.equal(shown(join(old, fixed, [], false).items).length, 5, 'in another answer they are other questions');
  const other = { questions: [{ number: 1, q: q('Mana yang benar?', { options: ['x', 'y'] }) }], lost: [] };
  assert.equal(shown(join(old, other, [], true).items).length, 4, 'nor does it take the place of a question from an earlier answer');
  const lost = [{ number: 2, source: 'x' }];
  assert.deepEqual(join([], { questions: [], lost: [{ number: 1, source: 'x' }] }, lost, true).lost, lost, 'a question that is still broken keeps its number');
});
test('which text is a corrected one', () => {
  const text = JSON.stringify(answer('Satu', 'Dua'));
  assert.deepEqual([text, `${text}\n${JSON.stringify(answer('Tiga'))}`, text.replace('Dua', 'Dua belas'), text.slice(0, -20)].map((one) => isSameText(text, one)), [true, true, true, true]);
  assert.deepEqual([isSameText(text, JSON.stringify(answer('Tiga'))), isSameText('', text), isSameText(text, 'x')], [false, false, false]);
});

test('hostile questions are judged quickly', () => {
  for (const bit of ['$', '$ ', '`', '`` ', '$\nu', '$5\nu ', '\f', '\ni', '\ue000', '\n\n$\t', '$$\neq', '```\n']) {
    const hostile = q(bit.repeat(8000 / bit.length), { explanation: bit.repeat(8000 / bit.length) });
    const start = performance.now();
    damage(hostile);
    repair(hostile);
    assert.ok(performance.now() - start < 500, `${JSON.stringify(bit)}: ${performance.now() - start} ms`);
  }
});

test('only whole questions without damage are added, and only those the teacher wants', () => {
  const good = item(1, q('x')), draft = item(2, q('x', { correct: 0 })), hurt = item(3, q('$\frac{1}{2}$')), out = item(4, q('x'), { use: false }), broken = item(5, q('$\\frac{1$'));
  assert.deepEqual([good, draft, hurt, { ...hurt, fine: true }, broken].map((one) => isReady(one, rules)), [true, false, false, true, true]);
  const { ready, waiting, left, over } = sort([good, draft, hurt, out, broken], rules, 1);
  assert.deepEqual([ready.map((i) => i.number), waiting.map((i) => i.number), left, over], [[1, 5], [2, 3], 1, 1]);
  assert.equal(sort([good], rules, 1).over, 0);
});
