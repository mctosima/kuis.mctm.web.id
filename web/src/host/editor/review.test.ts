import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAnswer } from './paste.ts';
import type { Question, Rules } from './questions.ts';
import { damage, isReady, type Item, repair, sort } from './review.ts';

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
  ] as const) {
    const hurt = undoubled(tex);
    assert.deepEqual(damage(hurt), commands, tex);
    assert.equal(repair(hurt).text, tex);
    assert.deepEqual(damage(repair(hurt)), []);
  }
});
test('real line breaks and tabs stay, also in code', () => {
  for (const text of [
    'Kode ini:\n```python\nu = 2\n\to = 3\n\text = $x$\nexists = 1\n```', '`a\tan`', 'Dua hal:\ni. satu\nii. dua', '$x$\nmaka', '$a\n= b$', 'Kolom\tnilai', 'Harga $5\nitu murah', '$\\frac{1}{2}$\n$\\neq$',
  ]) assert.deepEqual([damage(q(text)), repair(q(text)).text], [[], text], JSON.stringify(text));
});
test('a repair leaves the line breaks around it alone', () => {
  const text = 'Jika\n```c\nint n;\nu = 1;\n```\nhitung $\frac{1}{2}$\nlalu $a \neq b$';
  assert.equal(repair(q(text)).text, 'Jika\n```c\nint n;\nu = 1;\n```\nhitung $\\frac{1}{2}$\nlalu $a \\neq b$');
  const all = q('x', { options: ['$\theta$', 'b'], explanation: '$\right$' });
  assert.deepEqual([damage(all), repair(all).options, repair(all).explanation], [['\\theta', '\\right'], ['$\\theta$', 'b'], '$\\right$']);
});

test('only whole questions without damage are added, and only those the teacher wants', () => {
  const good = item(1, q('x')), draft = item(2, q('x', { correct: 0 })), hurt = item(3, q('$\frac{1}{2}$')), out = item(4, q('x'), { use: false }), broken = item(5, q('$\\frac{1$'));
  assert.deepEqual([good, draft, hurt, { ...hurt, fine: true }, broken].map((one) => isReady(one, rules)), [true, false, false, true, true]);
  const { ready, waiting, left, over } = sort([good, draft, hurt, out, broken], rules, 1);
  assert.deepEqual([ready.map((i) => i.number), waiting.map((i) => i.number), left, over], [[1, 5], [2, 3], 1, 1]);
  assert.equal(sort([good], rules, 1).over, 0);
});
