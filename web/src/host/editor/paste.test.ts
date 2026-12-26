import assert from 'node:assert/strict';
import { test } from 'node:test';
import { id } from '../../strings.ts';
import { longestAnswer, readAnswer, unescape } from './paste.ts';
import { check, type Rules } from './questions.ts';

const rules: Rules = {
  limits: { questions: 100, text: 2000, option: 300, explanation: 2000 },
  types: { multiple_choice: { min: 2, max: 6 }, true_false: { min: 2, max: 2 } },
};
const one = (text: string, more: object = {}) => ({ type: 'multiple_choice', text, options: ['a', 'b'], correct: 2, explanation: 'c', ...more });
const list = (...all: object[]) => JSON.stringify({ questions: all }, null, 2);
const read = (text: string, with_ = rules) => {
  const answer = readAnswer(text, with_);
  assert.ok(answer.ok, answer.ok ? '' : answer.reason);
  return answer;
};
const texts = (text: string) => read(text).questions.map(({ q }) => q.text);
const reason = (text: string, with_ = rules) => {
  const answer = readAnswer(text, with_);
  return answer.ok ? 'ok' : answer.reason;
};
const first = (fields: object) => read(list(fields)).questions[0].q;

test('the documented format', () => {
  const answer = read(list(one('Satu'), one('Dua')));
  assert.deepEqual(answer, { ok: true, questions: [{ number: 1, q: one('Satu') }, { number: 2, q: one('Dua') }], lost: [], cutOff: false, more: 0, fromZero: false });
});
test('a code block, text around it, a bare list, one question, and several blocks', () => {
  const both = list(one('Satu'), one('Dua'));
  for (const text of [
    `\`\`\`json\n${both}\n\`\`\``, `Tentu! Berikut [2 soal] {untukmu}:\n\n\`\`\`\n${both}\n\`\`\`\nSemoga "membantu" [1].`, JSON.stringify([one('Satu'), one('Dua')]),
    `${list(one('Satu'))}\nLanjutannya:\n${list(one('Dua'))}`, `${JSON.stringify(one('Satu'))},\n${JSON.stringify(one('Dua'))}`, JSON.stringify({ kuis: { questions: [one('Satu'), one('Dua')] } }),
    JSON.stringify({ judul: 'x', questions: [one('Satu'), one('Dua')], jumlah: 2 }), `\ufeff${both.replaceAll('"\n', '"\r\n')}`,
  ]) assert.deepEqual(texts(text), ['Satu', 'Dua'], text);
});
test('code in a question does not end the code block around the answer', () => {
  const code = 'Apa hasilnya?\n```python\nprint({"a": [1, 2]})\n```';
  assert.deepEqual(texts(`\`\`\`json\n${list(one(code), one('Dua'))}\n\`\`\``), [code, 'Dua']);
});
test('whatever JSON.stringify writes is read back the same', () => {
  const odd = ['"', '\\', '\\"', '",', '"}', '{"questions": []}', 'a": 1', '\n\t', '😀', '\u2028', '$\\frac{1}{2}$', '\\\\', '}{', ']}', "'"];
  for (const text of odd) for (const more of odd) assert.deepEqual(read(list(one(text + more, { options: [text, more], explanation: more }))).questions[0].q, one(text + more, { options: [text, more], explanation: more }));
});

test('a backslash that was not doubled stays a backslash, where JSON has no such escape', () => {
  assert.equal(unescape(String.raw`$\sin x + \alpha$ dan \$5`), String.raw`$\sin x + \alpha$ dan \$5`);
  assert.equal(unescape(String.raw`$\\frac{1}{2}$ \"ya\" \/ é \u00e9`), String.raw`$\frac{1}{2}$ "ya" / é é`);
  assert.equal(unescape(String.raw`\underline{x}`), String.raw`\underline{x}`);
  assert.equal(unescape('a\\nb\\tc'), 'a\nb\tc');
});
test('the line break of LaTeX survives when nothing was doubled, and is not doubled when all was', () => {
  assert.equal(unescape(String.raw`\sin x \\ \cos x`), String.raw`\sin x \\ \cos x`);
  assert.equal(unescape(String.raw`\\sin x \\\\ \\cos x`), String.raw`\sin x \\ \cos x`);
  assert.equal(unescape(String.raw`C:\\ dan D:\\`), String.raw`C:\ dan D:` + '\\');
});
test('quotes that were not escaped, real line breaks, commas too many, and round quotes', () => {
  assert.deepEqual(texts('{"questions": [{"text": "Arti kata "graf", menurutmu", "options": ["si "a"", "b",], "correct": 1,},]}'), ['Arti kata "graf", menurutmu']);
  assert.deepEqual(texts('{"questions": [{"text": "Baris\nkedua", "options": ["a", "b"], "correct": 1}]}'), ['Baris\nkedua']);
  assert.deepEqual(texts('{“questions”: [{“text”: “Satu”, “options”: [“a”, “b”], “correct”: 1}]}'), ['Satu']);
});

test('a question that cannot be read does not cost the others', () => {
  for (const broken of [
    '{"type": "multiple_choice" "text": "x"}', '{"text": "$\\\\frac{1}{2}$", "options": ["a", "b"], "correct": dua}', '{"text": "x", "options": ["a", "b", "correct": 1}', '{"foo": 1}',
    '{"type": "multiple_choice", "text": "x", "options": ["a", "b"], "correct": 1, "explanation": "tanpa penutup }',
  ]) {
    const answer = read(`{"questions": [${JSON.stringify(one('Satu'))},\n${broken},\n${JSON.stringify(one('Tiga'))}]}`);
    assert.deepEqual([answer.questions.map(({ number, q }) => [number, q.text]), answer.lost.map((l) => l.number), answer.cutOff], [[[1, 'Satu'], [3, 'Tiga']], [2], false], broken);
    assert.ok(answer.lost[0].source.startsWith(broken.slice(0, 10)));
  }
});
test('an answer that was cut off keeps every whole question, wherever it stops', () => {
  const whole = list(one('Satu', { explanation: 'Karena "x", ya' }), one('Dua'));
  const [end1, end2] = [whole.indexOf('}') + 1, whole.lastIndexOf('}', whole.length - 2) + 1];
  for (let n = whole.indexOf('"Satu"'); n < whole.length - 1; n++) {
    const answer = readAnswer(whole.slice(0, n), rules);
    if (n < end1) assert.deepEqual(answer, { ok: false, reason: 'cut_off' }, whole.slice(0, n));
    else if (n < end2 || !/\]/.test(whole.slice(end2, n))) assert.deepEqual(answer.ok && [answer.questions.length, answer.cutOff, answer.lost], [n < end2 ? 1 : 2, true, []], whole.slice(0, n));
  }
});
test('says what is wrong with a text without questions', () => {
  assert.equal(reason(' \n'), 'empty');
  assert.equal(reason('Maaf, saya tidak bisa membantu.'), 'no_json');
  assert.equal(reason('{"questions": []}'), 'no_questions');
  assert.equal(reason('[1, 2, 3] {"nama": "x"}'), 'no_questions');
  assert.equal(reason('[{"nama": "x"}]'), 'unreadable');
  assert.equal(reason('{"questions": [{"text": Satu}]}'), 'unreadable');
  assert.equal(reason('x'.repeat(longestAnswer(rules) + 1)), 'too_long');
});

test('fields of the wrong kind are left empty, and unknown ones ignored', () => {
  const q = first({ type: 7, text: { a: 1 }, options: [1, null, true, ['x'], 'b\u0000\u0007'], correct: 1.5, explanation: null, settings: { time_limit: 1 }, __proto__: { x: 1 }, html: '<img>' });
  assert.deepEqual(q, { type: 'multiple_choice', text: '', options: ['1', '', 'true', '', 'b'], correct: 0, explanation: '' });
  assert.deepEqual(first({ text: 'x', options: 'a, b' }).options, []);
  assert.equal(first(one('<img src=x onerror=alert(1)>')).text, '<img src=x onerror=alert(1)>', 'only text');
  assert.equal(first(one('a\ud83d')).text, 'a\ufffd');
});
test('the correct answer as a number, a letter, or its text, when that means only one option', () => {
  const at = (correct: unknown, options = ['x', 'y', 'z']) => first(one('?', { correct, options })).correct;
  assert.deepEqual([3, '3', 'c', 'C', 'z', 0, -1, null, 'apa', '10^2'].map((c) => at(c)), [3, 3, 3, 3, 3, 0, 0, 0, 0, 0]);
  assert.equal(at('2', ['2', '4']), 0, 'the second one, or the first with the text 2');
  assert.equal(at('2', ['1', '2']), 2);
  assert.equal(at(9), 9, 'the check says that it does not exist');
  assert.deepEqual([0, 1].map((correct) => read(list(one('Satu', { correct }))).fromZero), [true, false]);
});
test('true or false', () => {
  assert.deepEqual(first({ type: 'true_false', text: 'x', correct: false }), { type: 'true_false', text: 'x', options: ['Benar', 'Salah'], correct: 2, explanation: '' });
  assert.equal(first({ text: 'x', options: ['Benar', 'Salah'], correct: 1 }).type, 'true_false');
  assert.equal(first({ type: 'True-False', text: 'x', options: ['Benar', 'Salah'], correct: 1 }).type, 'true_false');
  assert.deepEqual(check(first({ type: 'bluff', text: 'x' }), rules).map((i) => i.code), ['type_unknown', 'correct_missing']);
});

test('absurd sizes: never more than a quiz can have, and quick', () => {
  const small = { ...rules, limits: { questions: 2, text: 10, option: 10, explanation: 10 } };
  const many = read(list(one('1'), one('2'), one('3'), one('4')), { ...small, limits: { ...rules.limits, questions: 2 } });
  assert.deepEqual([many.questions.length, many.more], [2, 2]);
  const { q, cut } = read(list(one('x'.repeat(50_000), { options: Array(5000).fill('a') }))).questions[0];
  assert.equal(cut, true);
  assert.ok(q.text.length <= 8000 && q.options.length <= 12);
  assert.deepEqual(check(q, rules).map((i) => i.code), ['options_too_many', 'text_too_long'], 'still too long, so it cannot be added unseen');

  const size = longestAnswer(rules);
  const start = performance.now();
  for (const bit of ['[', '{', '{"text":', '[{"text":"', '{"a', '"', '\\', '[{"a":1},', '{"x":[1,', '"questions":[{"text":"a"},', '} ', '{"text":"a" ']) readAnswer(bit.repeat(size / bit.length), rules);
  readAnswer(`[${'{"a":"b}, {"'.repeat(size / 14)}",!`, rules); // every question runs to the end before it turns out wrong
  assert.ok(performance.now() - start < 8000, `${performance.now() - start} ms`);
});

test('the prompt follows the limits and types of the server, and its own example can be read', () => {
  const types = Object.entries(rules.types).map(([name, size]) => ({ name, ...size }));
  const prompt = id.editor.paste.write({ topic: '', types, limits: { text: 1234, option: 56, explanation: 789 }, room: 17 });
  for (const part of ['2 sampai 6 pilihan', '1.234 karakter', 'setiap pilihan 56', 'penjelasan 789', 'Paling banyak 17 soal', 'dihitung dari 1', '$\\\\frac{1}{2}$', 'tanyakan dulu kepada saya']) assert.ok(prompt.includes(part), part);
  const { questions, lost, cutOff } = read(prompt);
  assert.deepEqual([questions.map(({ q }) => check(q, rules)), lost, cutOff], [[[], []], [], false]);
  assert.equal(questions[0].q.options[0], '$\\frac{2}{6}$');
  assert.ok(!id.editor.paste.write({ topic: 'Graf', types: types.slice(0, 1), limits: rules.limits, room: 1 }).includes('true_false'));
});
