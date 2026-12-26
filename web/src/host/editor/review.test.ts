import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Found, readAnswer } from './paste.ts';
import type { Question, Rules } from './questions.ts';
import { damage, edit, isReady, type Item, join, repair, sort } from './review.ts';

const rules: Rules = {
  limits: { questions: 100, text: 2000, option: 300, explanation: 2000 },
  types: { multiple_choice: { min: 2, max: 6 }, true_false: { min: 2, max: 2 } },
};
const q = (text: string, more: Partial<Question> = {}): Question => ({ type: 'multiple_choice', text, options: ['a', 'b'], correct: 1, explanation: '', ...more });
const item = (number: number, question: Question, more: Partial<Item> = {}): Item => ({ number, q: question, use: true, origin: question, ...more });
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
  const { items } = join([], answer('1', '2'), []);
  items[0] = { ...items[0], q: q('1 diubah') };
  const next = join(items, answer('3', '4'), []);
  assert.deepEqual([shown(next.items), next.known, next.replaced], [[[1, '1 diubah'], [2, '2'], [3, '3'], [4, '4']], 0, 0]);
  const third = join(next.items, { ...answer('5'), lost: [{ number: 2, source: 'x' }] }, []);
  assert.deepEqual([shown(third.items).length, third.lost], [5, [{ number: 6, source: 'x' }]]);
  assert.deepEqual(shown(join(third.items, answer('7'), third.lost).items).at(-1), [7, '7'], 'the number of the lost one is not used again');
  assert.deepEqual(join([], { questions: [], lost: [{ number: 1, source: 'x' }] }, [{ number: 2, source: 'x' }]).lost, [{ number: 2, source: 'x' }], 'one that is still broken keeps its number');
});
test('the same question is not repeated, also when the teacher changed it', () => {
  const { items } = join([], answer('1', '2'), []);
  items[0] = { ...items[0], q: q('1 diubah'), use: false };
  const next = join(items, answer('1', '2', '3'), []);
  assert.deepEqual([shown(next.items), next.items[0].use, next.known, next.replaced, next.kept], [[[1, '1 diubah'], [2, '2'], [3, '3']], false, 2, 0, 0]);
  assert.deepEqual(shown(join([], answer('1', '1'), []).items), [[1, '1'], [2, '1']], 'twice in one answer is twice');
});

/** What the window shows after these answers, one after the other. */
const after = (...answers: string[]) => {
  let result = join([], { questions: [], lost: [] }, []);
  for (const text of answers) {
    const found = readAnswer(text, rules);
    assert.ok(found.ok);
    result = join(result.items, found, []);
  }
  return result;
};
const five = [0, 1, 2, 3, 0].map((correct, i) => q(`Soal ${i}`, { options: ['a', 'b', 'c', 'd'].map((o) => `${o}${i}`), correct, explanation: `Karena ${i}` }));
test('an answer that counted from 0, then the corrected one: five stay five', () => {
  const fixed = five.map((one) => ({ ...one, correct: one.correct + 1 }));
  const { items, known, replaced, kept } = after(JSON.stringify(five), JSON.stringify(fixed));
  assert.deepEqual([items.map((item) => item.q), items.map((item) => item.number), known, replaced, kept], [fixed, [1, 2, 3, 4, 5], 0, 5, 0]);
  assert.deepEqual(items.filter((item) => item.fromZero), []);
});
test('counting from 0 stays a doubt on each question until it has a new version', () => {
  const abc = (...correct: number[]) => correct.map((n, i) => q(`Soal ${'ABC'[i]}`, { options: ['a', 'b', 'c', 'd'].map((o) => `${o}${'ABC'[i]}`), correct: n }));
  const first = JSON.stringify(abc(0, 2, 1));
  const fixed = abc(1, 3, 2);
  const [d, e] = [q('Soal D'), q('Soal E', { correct: 2 })];
  const marked = (...answers: string[]) => after(...answers).items.filter((item) => item.fromZero).map((item) => item.q.text);
  const onlyA = JSON.stringify([fixed[0]]);
  const more = JSON.stringify([d, e]);
  assert.deepEqual(marked(first), ['Soal A', 'Soal B', 'Soal C']);
  assert.deepEqual(marked(first, onlyA), ['Soal B', 'Soal C']);
  assert.deepEqual(marked(first, onlyA, more), ['Soal B', 'Soal C']);
  assert.deepEqual(marked(first, onlyA, more, JSON.stringify(fixed)), []);
  assert.deepEqual(marked(first, first), ['Soal A', 'Soal B', 'Soal C'], 'the same answer again');
  assert.deepEqual(marked(first, JSON.stringify([abc(0, 2, 1)[1], d])), ['Soal A', 'Soal B', 'Soal C'], 'unchanged in an answer without a 0');
  assert.deepEqual(marked(JSON.stringify(abc(0, 2, 1).slice(1)), first), ['Soal B', 'Soal C', 'Soal A'], 'there before, and now in an answer with a 0');
  assert.deepEqual(marked(first, JSON.stringify([{ ...abc(0, 2, 1)[1], explanation: 'Lain' }])), ['Soal A', 'Soal B', 'Soal C'], 'a new version with the same number');
  assert.deepEqual(after(first, onlyA, more).items.map((item) => item.q), [fixed[0], ...abc(0, 2, 1).slice(1), d, e], 'the mark is not part of a question');
});
test('the teacher who marks another correct answer takes the doubt about counting from 0 away', () => {
  const read = item(1, q('x'), { fromZero: true });
  assert.deepEqual([edit(read, q('y')).fromZero, edit(read, q('x', { correct: 2 })).fromZero], [true, false]);
});
test('an answer without doubled backslashes, then the corrected one', () => {
  const right = [
    q('Berapa $\\frac{1}{2} + \\theta$?', { options: ['$\\frac{1}{4}$', '$\\sin x$', '$\\neq$'] }), q('Hitung:\n$$\\begin{cases}x+y=1\\\\x-y=2\\end{cases}$$', { options: ['$\\beta$', '1'] }), q('$\\sin x \\to 0$'),
  ];
  const doubled = JSON.stringify(right);
  const bare = doubled.replaceAll('\\\\', '\\');
  const { items, replaced } = after(bare, doubled);
  assert.deepEqual([items.map((item) => item.q), items.flatMap((item) => damage(item.q)), replaced > 0], [right, [], true]);
  // The button that repairs formulas is not a change by the teacher.
  const old = after(bare).items.map((item) => ({ ...item, q: repair(item.q) }));
  const found = readAnswer(JSON.stringify(right.map((one) => ({ ...one, correct: 2 }))), rules);
  assert.ok(found.ok);
  const next = join(old, found, []);
  assert.deepEqual([next.items.map((item) => item.q.correct), next.kept], [[2, 2, 2], 0]);
});
test('other questions stay beside each other, whatever else is the same', () => {
  const options = ['O(1)', 'O(n)', 'O(log n)', 'O(n^2)'];
  const base = q('Berapa kompleksitas pencarian biner?', { options, explanation: 'Lihat catatan.' });
  for (const [name, other] of Object.entries({
    'other text': { ...base, text: 'Berapa kompleksitas pencarian linear?' },
    'other options': { ...base, options: ['1', '2', '3', 'O(1)'] },
    'other type': { ...base, type: 'true_false', options: ['Benar', 'Salah'] },
    'no text': { ...base, text: '' },
  })) for (const [first, second] of [[base, other], [other, base]]) {
    const { items, known, replaced, kept } = after(JSON.stringify([first]), JSON.stringify([second]));
    assert.deepEqual([items.map((item) => item.q), known, replaced, kept], [[first, second], 0, 0, 0], name);
  }
  const empty = q('', { options: ['a', 'b'] });
  assert.equal(after(JSON.stringify([empty]), JSON.stringify([{ ...empty, correct: 2 }])).items.length, 2, 'nothing to recognize it by');
});
test('each question gets its own new version: the most equal options first', () => {
  const which = (...options: string[]) => q('Manakah yang benar?', { options });
  const old = [which('a', 'b', 'c', 'd'), which('a', 'b', 'x', 'y')];
  const { items } = after(JSON.stringify(old), JSON.stringify([which('a', 'b', 'x', 'z'), which('a', 'b', 'c', 'e'), which('a', 'b', 'x', 'w')]));
  assert.deepEqual(items.map((item) => item.q.options.join('')), ['abce', 'abxz', 'abxw']);
  assert.deepEqual(after(JSON.stringify(old), JSON.stringify([which('a', 'b', 'c', 'x'), old[0]])).items.map((item) => item.q.options.join('')), ['abcd', 'abcx'], 'an equal one goes before all');
  assert.deepEqual(after(JSON.stringify([which('a', ' b ')]), JSON.stringify([q('Manakah  yang\nbenar?')])).replaced, 1, 'spaces do not matter');
});
test('a new version keeps what the teacher changed or left out', () => {
  const { items } = join([], { questions: five.map((one, i) => ({ number: i + 1, q: one })), lost: [] }, []);
  items[0] = { ...items[0], q: { ...items[0].q, text: 'Diubah', correct: 3 } };
  items[1] = { ...items[1], use: false };
  items[2] = { ...items[2], q: { ...items[2].q, correct: 3 } }; // already what the new version says
  const fixed = { questions: five.map((one, i): Found => ({ number: i + 1, q: { ...one, correct: one.correct + 1 } })), lost: [] };
  const next = join(items, fixed, []);
  assert.deepEqual([next.items.map((item) => [item.q.text, item.q.correct, item.use]), next.known, next.replaced, next.kept],
    [[['Diubah', 3, true], ['Soal 1', 2, false], ['Soal 2', 3, true], ['Soal 3', 4, true], ['Soal 4', 1, true]], 1, 3, 1]);
});
test('a question that is read again without guessing is no longer marked', () => {
  const one = { number: 1, q: q('x') };
  const guessed = { questions: [{ ...one, guessed: true }], lost: [] }, sure = { questions: [one], lost: [] };
  const { items } = join([], guessed, []);
  assert.deepEqual([items, join(items, guessed, []).items, join(items, sure, []).items].map(([item]) => isReady(item, rules)), [false, false, true]);
  assert.equal(isReady(join([{ ...items[0], guessed: false }], guessed, []).items[0], rules), true, 'nor marked again after the teacher checked it');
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
