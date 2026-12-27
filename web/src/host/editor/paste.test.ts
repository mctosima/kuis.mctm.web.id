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
  assert.deepEqual(answer, { ok: true, questions: [{ number: 1, q: one('Satu') }, { number: 2, q: one('Dua') }], lost: [], cutOff: false, more: 0 });
});
test('an AI cannot give a question an image', () => {
  assert.deepEqual(first(one('Satu', { image: 'a.png' })), one('Satu'));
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
test('commands that JSON has as an escape also show that nothing was doubled', () => {
  assert.equal(unescape(String.raw`$$\frac{1}{2} \\ \frac{3}{4}$$`), '$$\frac{1}{2} \\\\ \frac{3}{4}$$');
  assert.equal(unescape(String.raw`\begin{matrix} 1 \\ 2`), '\begin{matrix} 1 \\\\ 2');
  assert.equal(unescape(String.raw`$\theta \\ \neq$`), '$\theta \\\\ \neq$');
  // Right as it is, so it means what JSON.parse says.
  for (const text of ['Folder C:\\\nu = 3', '$x$\nu = 3, C:\\ dan D:\\', '$$1 \\\\ 2\nu$$', '$1 \\\\\\\\ 2 \nu$', 'a\tan\\ b', '$x\n= \\ 2$'])
    assert.equal(unescape(JSON.stringify(text).slice(1, -1)), text, JSON.stringify(text));
});
test('a LaTeX line break in front of a letter survives beside a command that JSON does not have', () => {
  const cases = String.raw`$$\begin{cases}x+y=1\\x-y=2\end{cases}$$`;
  assert.equal(unescape(cases), cases.replace('\\b', '\b'));
  assert.equal(unescape(String.raw`$$\begin{cases}x+y=1\\\\x-y=2\\end{cases}$$`.replace('\\b', '\\\\b')), cases, 'all doubled');
  assert.equal(unescape(String.raw`$\sin x$ dan $\\frac{1}{2} \\times 3$`), String.raw`$\sin x$ dan $\frac{1}{2} \times 3$`, 'some doubled');
  assert.equal(unescape(String.raw`$\\alpha$, C:\\x`), String.raw`$\alpha$, C:\x`);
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
test('a broken question without its end does not swallow the next one', () => {
  const [q1, q3, q4] = ['Satu', 'Tiga', 'Empat'].map((text) => JSON.stringify(one(text)));
  for (const broken of [JSON.stringify(one('Dua')).slice(0, -1), '{"type": "multiple_choice", "text": "Dua", "options": ["a", "b"', '{"text": "Dua', '{"text": "Dua", "options": ["a", "b"], "correct": 1, "explanation": "x"']) {
    for (const comma of [', ', '\n']) {
      const answer = read(`{"questions": [${q1}, ${broken}${comma}${q3}, ${q4}]}`);
      assert.deepEqual([answer.questions.map(({ number, q }) => [number, q.text]), answer.lost.map((l) => l.number), answer.cutOff], [[[1, 'Satu'], [3, 'Tiga'], [4, 'Empat']], [2], false], broken + comma);
    }
  }
  const own = (id: number, end = '}') => JSON.stringify({ id, ...one(String(id)) }).slice(0, -1) + end;
  assert.deepEqual(texts(`[${own(1)}, ${own(2, '')}, ${own(3)}]`), ['1', '3'], 'questions that start with a field of their own');
});
test('the next part of an answer that was cut off is read too, wherever the first part stopped', () => {
  const first = `{"questions": [${JSON.stringify(one('Satu'))}, ${JSON.stringify(one('Dua', { explanation: '' }))}`;
  const second = list(one('Tiga'), one('Empat'), one('Lima'));
  for (let n = first.indexOf('}') + 1; n <= first.length; n++) for (const between of ['\n', '', '\n```\nLanjutannya:\n```json\n']) {
    const text = first.slice(0, n) + between + second;
    const answer = read(text);
    const [found, lost] = [answer.questions.map(({ q }) => q.text), answer.lost.length];
    assert.deepEqual([found.filter((x) => x !== 'Dua'), answer.cutOff], [['Satu', 'Tiga', 'Empat', 'Lima'], false], text);
    if (n > first.indexOf('{', 20) + 1 && n < first.length) assert.equal(found.length + lost, 5, text);
  }
});
test('an answer that stops between two questions, or right after a broken one, is called cut off', () => {
  const start = `{"questions": [${JSON.stringify(one('Satu'))},`;
  assert.equal(read(`${start}\n\nMau saya lanjutkan?`).cutOff, true);
  const answer = read(`${start} {"text": Dua, "options": ["a"`);
  assert.deepEqual([answer.lost.length, answer.cutOff], [1, true]);
});
test('a valid question that contains the format is one question', () => {
  const code = 'Apa isi `{"type": "x", "text": "y"}` dan {"questions": [{"text": "z"}]}?';
  const answer = read(`[{"text": rusak}, ${JSON.stringify(one(code))}, ${JSON.stringify(one('Tiga'))}]`);
  assert.deepEqual([answer.questions.map(({ q }) => q.text), answer.lost.length], [[code, 'Tiga'], 1]);
});
test('a question with quotes that were not escaped is only a guess', () => {
  const guess = (fields: string) => {
    const answer = read(`{"questions": [${JSON.stringify(one('Satu'))}, {${fields}}, ${JSON.stringify(one('Tiga'))}]}`);
    assert.deepEqual([answer.questions.length, answer.questions[0].guessed, answer.questions[2].guessed, answer.lost, answer.cutOff], [3, undefined, undefined, [], false], fields);
    return answer.questions[1];
  };
  for (const fields of [
    '"text": "Mana yang benar?", "options": ["print("a", "b")", "print("a")", "print(a)"], "correct": 2', '"text": "x", "options": ["a", "b"], "correct": 1, "explanation": "pakai {"a": "b"} saja"',
    '"text": "x", "options": ["a", "b"], "correct": 1, "explanation": "kurung "}" di akhir"', '"text": "Arti kata "graf" itu", "options": ["a", "b"], "correct": 1',
  ]) assert.equal(guess(fields).guessed, true, fields);
  assert.equal(guess(JSON.stringify(one('kata "graf" dan {"a": "b"}')).slice(1, -1)).guessed, undefined);
  assert.equal(read('{"text": "x", "options": ["a", "b"], "correct": 1, "explanation": "pakai {"a": "b"} saja"}').questions[0].guessed, true, 'also outside a list');
});
test('an option that a quoted comma split in two is a guess, and valid JSON is not', () => {
  const guessed = (options: string) => read(`{"questions": [{"text": "x", "options": ${options}, "correct": 2}, ${JSON.stringify(one('Dua'))}]}`).questions.map((found) => found.guessed);
  for (const options of [
    '["s.split(",")", "s.split()", "s.join()"]', '["s.split(",")","s.split()"]', '["s.split(", ")", "s.split()"]', '["a", "s.split(",").pop()"]', '["f(x[",", 1])","b"]', '["print(a, sep=",")", "print(a)"]',
    '["Tanda ",", yaitu koma", "titik"]', '["Tanda ",", yaitu koma","titik"]', '["Tanda ", " di tengah", "titik"]', '[\n  "Tanda ",", yaitu koma",\n  "titik"\n]',
  ]) assert.deepEqual(guessed(options), [true, undefined], options);
  for (const options of [
    ['[0, 1)', '(0, 1]'], ['[0, 1[', ']0, 1]'], [']0, 1[', ']0, 1]', '[0, 1['], [':)', ':('], [':(', ':)'], ['Sedih :(', 'Senang :)', ';)'], ['(', ')', '[', ']'], ['.', ',', ';'], ['s.split(",")', 's.split(", ")', 's.split()'],
    ['f(x', 'f(x)', 'f x)'], ['a) satu', 'b) dua'], ['$[0, 1)$', '$(0, 1]$'], ['', ' ', 'a '], ['-1', '(2)', '"'],
  ]) for (const text of [JSON.stringify(options), JSON.stringify(options, null, 2), `[${options.map((o) => JSON.stringify(o)).join(', ')}]`, `[${options.map((o) => JSON.stringify(o)).join(',\n')}]`, `[ ${options.map((o) => JSON.stringify(o)).join(' , ')} ]`])
    assert.deepEqual(guessed(text), [undefined, undefined], text);
  assert.deepEqual(guessed('["a","b",\n"c","d"]'), [undefined, undefined], 'broken over two lines');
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
  const marks = [0, '0', 1].map((correct) => read(list(one('Satu', { correct }), one('Dua'))).questions.map((found) => found.fromZero));
  assert.deepEqual(marks, [[true, true], [true, true], [undefined, undefined]], 'one 0 marks the whole answer');
});
test('a number with a zero in front does not cost its question', () => {
  const answer = read(`{"questions": [${JSON.stringify(one('Satu'))}, {"text": "Dua", "options": ["a", "b"], "correct": 02}, {"no": 03, "text": "Tiga", "options": [007, 7], "correct": 01}]}`);
  assert.deepEqual([answer.questions.map(({ q }) => [q.text, q.correct]), answer.lost], [[['Satu', 2], ['Dua', 2], ['Tiga', 1]], []]);
  assert.deepEqual(answer.questions[2].q.options, ['007', '7'], 'as it was written');
  assert.deepEqual(read('{"no": 01, "text": "x", "options": ["a", "b"], "correct": "02"}').questions[0].q.correct, 2, 'also outside a list');
  assert.equal(first(one('x', { options: ['02', 'b'], correct: '02' })).correct, 0, 'the second one, or the first with the text 02');
  assert.equal(read('[{"text": "x", "options": ["a", "b"], "correct": 00}]').questions[0].fromZero, true);
});
test('a mistake in the reader itself is not taken for the end of an answer', () => {
  const { set } = Map.prototype;
  Map.prototype.set = () => { throw new TypeError('a mistake'); };
  try {
    assert.throws(() => readAnswer(list(one('Satu')), rules), TypeError);
  } finally {
    Map.prototype.set = set;
  }
});
test('a letter for true or false counts only when it can mean one of them', () => {
  const at = (correct: string, options?: string[], type = 'true_false') => first({ type, text: 'x', options, correct }).correct;
  assert.deepEqual(['B', 'b', ' B '].map((c) => at(c)), [0, 0, 0], 'Benar, or option B, which is Salah');
  assert.deepEqual(['S', 's', 'A', 'a', 'Benar', 'Salah', 'C', 'T'].map((c) => at(c)), [2, 2, 1, 1, 1, 2, 0, 0]);
  assert.equal(at('B', ['Benar', 'Salah']), 0);
  assert.deepEqual(['B', 'S', 'A'].map((c) => at(c, ['Salah', 'Benar'])), [2, 1, 1], 'both ways mean the same');
  assert.deepEqual(['T', 'F', 'B'].map((c) => at(c, ['True', 'False'])), [1, 2, 2]);
  assert.equal(at('B', ['Betul', 'Keliru']), 0);
  assert.equal(at('B', ['benar', 'salah'], 'multiple_choice'), 0, 'whatever the type is called');
  assert.equal(at('B', ['Bandung', 'Medan'], 'multiple_choice'), 2, 'other options have only their letter');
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
test('long runs of the same character are read in one go', () => {
  const size = longestAnswer(rules) - 100;
  for (const [before, bit, after] of [
    ['[{"a":b}', ' ', 'x'], ['[{"a":b}', '\n', ', x'], ['[{"a":b},', ' ', 'x'], ['[{"a":b} ', '} ', 'x'], ['[{"a":b} ', '{ ', 'x'], ['[{"a":b} ', '{"text" ', 'x'], ['[{"a":b} ', ']  ', 'x'],
    ['[{"text":"', '" ', 'x'], ['[{"text":"a"', ' ', '"x'], ['[{"text":"a",', ' ', 'x'], ['[{"text":"', '\\\\', 'x'], ['[', '{"text":x ', ''], ['[', '{"text":"a" b" ', ''], ['', '{"questions":[', ''], ['[{"text":"a"},', '{"questions":[', ''],
    ['', '{"questions":[{"text":"a"}', ''], ['[{"text":"$', '\\f$', '"}]'], ['[{"text":"$', '\\ni', '"}]'], ['[{"text":"a"} ', '{"text":"a"} x ', ''], ['', '[{"text":"a"} x', ''], ['[{"text":', '9', 'x'],
  ]) {
    const start = performance.now();
    readAnswer(before + bit.repeat((size - 20) / bit.length) + after, rules);
    const took = performance.now() - start;
    assert.ok(took < 2500, `${before}${bit}…${after}: ${took} ms`);
  }
});

test('the prompt follows the limits and types of the server, and its own example can be read', () => {
  const types = Object.entries(rules.types).map(([name, size]) => ({ name, ...size }));
  const prompt = id.editor.paste.write({ topic: '', types, limits: { text: 1234, option: 56, explanation: 789 }, room: 17 });
  for (const part of ['2 sampai 6 pilihan', '1.234 karakter', 'setiap pilihan 56', 'penjelasan 789', 'Paling banyak 17 soal', 'dihitung dari 1', '$\\\\frac{1}{2}$', 'tanyakan dulu kepada saya']) assert.ok(prompt.includes(part), part);
  // Other options, so they are not taken for the examples.
  const { questions, lost, cutOff } = read(prompt.replace('{2}{6}', '{2}{7}').replace('sebuah planet', 'planet'));
  assert.deepEqual([questions.map(({ q }) => check(q, rules)), lost, cutOff], [[[], []], [], false]);
  assert.equal(questions[0].q.options[0], '$\\frac{2}{7}$');
  assert.ok(!id.editor.paste.write({ topic: 'Graf', types: types.slice(0, 1), limits: rules.limits, room: 1 }).includes('true_false'));
});
test('the examples of the prompt are never questions', () => {
  const types = Object.entries(rules.types).map(([name, size]) => ({ name, ...size }));
  const write = (some = types) => id.editor.paste.write({ topic: 'Graf', types: some, limits: rules.limits, room: 9 });
  assert.equal(reason(write()), 'prompt');
  assert.equal(reason(write(types.slice(0, 1))), 'prompt');
  assert.equal(reason(write().replaceAll('\n', '\r\n')), 'prompt');
  const chat = read(`${write()}\n\nTentu!\n${list(one('Satu'), one('Matahari adalah sebuah planet.'))}`);
  assert.deepEqual([chat.questions.map(({ q }) => q.text), chat.examples, chat.lost, chat.cutOff], [['Satu', 'Matahari adalah sebuah planet.'], 2, [], false], 'only when all of it is the same');
  assert.equal(read(list(one('Satu'))).examples, undefined);
  assert.equal(reason(`${write()}\n{"questions": [{"text": rusak}]}`), 'unreadable');
  assert.equal(reason(`${write()}\n{"questions": [{"text": "terpo`), 'cut_off');
  const full = read(`${write()}${list(...Array.from({ length: 100 }, (_, i) => one(`${i}`)))}`);
  assert.deepEqual([full.questions.length, full.more], [100, 0], 'they take no place');
});
test('a type with the name of something that every object has is unknown', () => {
  for (const type of ['__proto__', 'constructor', 'toString', 'valueOf']) assert.deepEqual(check(first(one('x', { type })), rules).map((i) => i.code), ['type_unknown'], type);
});
