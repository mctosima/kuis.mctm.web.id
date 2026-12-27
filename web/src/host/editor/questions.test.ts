import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeType, check, content, emptyQuestion, type Entry, explain, inQuestion, isDraft, move, phoneRules, problems, type Question, removeOption, removeSetting, report, restoreOption, type Rules, setImage, summary } from './questions.ts';

const rules: Rules = {
  limits: { questions: 100, text: 2000, option: 300, explanation: 2000 },
  types: { multiple_choice: { min: 2, max: 6 }, true_false: { min: 2, max: 2 } },
};
const q = (correct: number): Question => ({ type: 'multiple_choice', text: 'x', options: ['a', 'b', 'c'], correct, explanation: '', settings: { time_limit: 20 } });
const codes = (question: Question, with_ = rules) => check(question, with_).map((i) => i.code + (i.option ?? ''));

test('removing the correct option leaves none marked', () => {
  const next = removeOption(q(2), 1);
  assert.equal(next.correct, 0);
  assert.deepEqual(next.options, ['a', 'c']);
  assert.deepEqual(next.settings, { time_limit: 20 });
  assert.deepEqual(check(next, rules), [{ code: 'correct_missing' }]);
  assert.equal(removeOption(q(3), 2).correct, 0, 'also when it was the last one');
  assert.equal(removeOption(q(1), 0).correct, 0, 'also when it was the first one');
});
test('removing another option keeps the same one marked', () => {
  const before = removeOption(q(3), 0);
  assert.equal(before.options[before.correct - 1], 'c');
  const after = removeOption(q(1), 2);
  assert.equal(after.options[after.correct - 1], 'a');
  assert.equal(removeOption(q(0), 0).correct, 0);
});
test('a removed option comes back where it was, with its mark', () => {
  for (const i of [0, 1, 2]) for (const correct of [0, 1, 2, 3]) {
    const before = q(correct);
    assert.deepEqual(restoreOption(removeOption(before, i), i, before.options[i], correct === i + 1), before);
  }
  const marked = { ...removeOption(q(2), 1), correct: 2 }; // "c" was marked in the meantime
  const back = restoreOption(marked, 1, 'b', true);
  assert.equal(back.options[back.correct - 1], 'c');
});
test('move', () => {
  assert.deepEqual(move([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
  assert.deepEqual(move([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
});

test('too long is not a draft, and an emoji is one character', () => {
  assert.deepEqual(check({ ...q(1), text: '🤠'.repeat(rules.limits.text) }, rules), []);
  const [issue] = check({ ...q(1), text: 'a'.repeat(rules.limits.text + 1) }, rules);
  assert.equal(issue.code, 'text_too_long');
  assert.equal(isDraft(issue), false);
});
test('limits and types come from the server', () => {
  const small: Rules = { limits: { questions: 1, text: 3, option: 2, explanation: 1 }, types: { multiple_choice: { min: 1, max: 3 }, poll: { min: 0, max: 9 } } };
  assert.deepEqual(codes({ ...q(1), text: 'abcd', options: ['abc'], explanation: 'ab' }, small), ['text_too_long', 'option_too_long1', 'explanation_too_long']);
  assert.deepEqual(codes({ ...q(1), type: 'poll' }, small), []);
  assert.deepEqual(emptyQuestion(small).options, ['', '', '']);
  assert.match(explain({ code: 'options_too_few' }, q(1), small), /1 pilihan/);
});
test('what the server refuses is seen before it is sent', () => {
  assert.deepEqual(codes({ ...q(9), options: Array(8).fill('') }), ['options_too_many', ...[1, 2, 3, 4, 5, 6].map((i) => `option_empty${i}`), 'correct_invalid']);
  assert.deepEqual(codes({ ...q(1), type: 'essay' }), ['type_unknown']);
  assert.deepEqual(codes({ ...q(0), text: ' \n', options: ['a'] }), ['options_too_few', 'text_missing', 'correct_missing']);
});

test('every field goes back, also the ones that this page does not know', () => {
  const strange = { ...q(2), type: 'essay', rubric: ['x'], settings: { time_limit: null, 'points.multiplier': 2 } } as Question;
  const entry: Entry = { key: 1, q: strange };
  assert.deepEqual(JSON.parse(content([entry])), [strange]);
  const edited = { ...entry, q: { ...removeOption(strange, 0), text: 'y' } };
  assert.deepEqual(JSON.parse(content([edited])), [{ ...strange, text: 'y', options: ['b', 'c'], correct: 1 }]);
});
test('a new question that nobody touched is not sent, a draft is', () => {
  const fresh: Entry = { key: 1, q: emptyQuestion(rules), fresh: true };
  assert.equal(content([fresh]), '[]');
  assert.equal(JSON.parse(content([{ ...fresh, fresh: false }])).length, 1);
  assert.equal(JSON.parse(content([{ ...fresh, q: { ...fresh.q, text: 'a' } }])).length, 1);
});

test('trying another type loses nothing', () => {
  const entry: Entry = { key: 1, q: q(2) };
  const other = changeType(entry, 'true_false', rules);
  assert.deepEqual([other.q.options, other.q.correct, other.q.settings], [['Benar', 'Salah'], 0, { time_limit: 20 }]);
  assert.deepEqual(changeType(other, 'multiple_choice', rules).q, entry.q);
  const strange: Entry = { key: 1, q: { ...q(2), type: 'essay' } };
  assert.deepEqual(changeType(strange, 'multiple_choice', rules).q, q(2));
  assert.deepEqual(changeType(changeType(strange, 'true_false', rules), 'multiple_choice', rules).q, q(2));
  const known = changeType(strange, 'multiple_choice', rules);
  assert.deepEqual(changeType(known, 'true_false', rules).q.options, ['Benar', 'Salah'], 'not the three options of the unknown type');
  assert.deepEqual(changeType(changeType(known, 'true_false', rules), 'multiple_choice', rules).q, q(2));
});

test('a wrong setting stays marked until it is gone, wherever the question goes', () => {
  const bad = { ...q(1), settings: { time_limit: 4, 'points.multiplier': 2 } };
  const list: Entry[] = [{ key: 1, q: emptyQuestion(rules), fresh: true }, { key: 2, q: q(1) }, { key: 3, q: bad }];
  const sent = content(list); // the first is not in it
  const after = report(move(list, 2, 0), sent, [{ question: 2, code: 'setting_invalid', setting: 'time_limit' }]);
  assert.deepEqual(after.map((e) => e.reported?.issues.length ?? 0), [1, 0, 0]);
  const edited = { ...after[0], q: { ...after[0].q, text: 'lain' } };
  assert.deepEqual(problems(edited, rules), [{ code: 'setting_invalid', setting: 'time_limit' }]);
  const fixed = { ...edited, q: removeSetting(edited.q, 'time_limit') };
  assert.deepEqual(fixed.q.settings, { 'points.multiplier': 2 });
  assert.deepEqual(problems(fixed, rules), []);
  assert.equal('settings' in removeSetting(q(1), 'time_limit'), false);
  const long = 'x'.repeat(80);
  assert.equal('settings' in removeSetting({ ...q(1), settings: { [long]: 1 } }, long.slice(0, 60)), false, 'the server shortens long names');
});
test('a problem that this page cannot see is said until the question changes', () => {
  const entry: Entry = { key: 1, q: q(1), reported: { q: q(1), issues: [] } };
  const [marked] = report([entry], content([entry]), [{ question: 1, code: 'from_the_future' }]);
  assert.deepEqual(summary(problems(marked, rules)), { text: 'Perlu diperbaiki: isi soal', blocked: true });
  assert.deepEqual(problems({ ...marked, q: { ...marked.q, text: 'y' } }, rules), []);
});
test('one line about a question', () => {
  const issues = [{ question: 2, code: 'text_missing' }, { question: 3, code: 'option_empty', option: 3 }, { question: 3, code: 'correct_missing' }];
  assert.equal(summary(inQuestion(issues, 1)), null);
  assert.equal(summary(inQuestion(undefined, 1)), null);
  assert.deepEqual(summary(inQuestion(issues, 3)), { text: 'Belum ada: pilihan C dan jawaban benar', blocked: false });
  assert.deepEqual(summary([1, 2, 3].map((option) => ({ code: 'option_empty', option })))?.text, 'Belum ada: 3 pilihan');
  assert.deepEqual(summary([{ code: 'text_missing' }, { code: 'explanation_too_long' }]), { text: 'Terlalu panjang: penjelasan', blocked: true });
  assert.equal(summary([{ code: 'setting_invalid', setting: 'x' }])?.text, 'Perlu diperbaiki: aturan khusus');
});

test('a phone shows a question by its own rules, then by those of the quiz', () => {
  const phone = { time_limit: 75, multiplier: 3, question_on_phone: false };
  const see = (settings: Question['settings'], with_: Rules = { ...rules, phone }, issues: Parameters<typeof phoneRules>[1] = []) => phoneRules({ ...q(1), settings }, issues, with_);
  assert.deepEqual(see(undefined), phone);
  assert.deepEqual(see({ time_limit: 20 }), { ...phone, time_limit: 20 });
  assert.deepEqual(see({ time_limit: null, 'points.multiplier': 0 }), { ...phone, time_limit: null, multiplier: 0 }, 'no limit, not scored');
  for (const wrong of ['20', 0, -5, 2.5, true, {}, NaN]) assert.equal(see({ time_limit: wrong }).time_limit, 75, `limit ${wrong}`);
  for (const wrong of ['2', -1, 1.5, null, []]) assert.equal(see({ 'points.multiplier': wrong }).multiplier, 3, `multiplier ${wrong}`);
  assert.deepEqual(see({ question_on_phone: true }), phone, 'only the quiz decides this');
  const refused = [{ code: 'setting_invalid', setting: 'time_limit' }];
  assert.deepEqual(see({ time_limit: 9999, 'points.multiplier': 2 }, undefined, refused), { ...phone, multiplier: 2 }, 'the server knows how much is too much');
});
test('without the rules of the quiz, a phone shows only what is known', () => {
  assert.deepEqual(phoneRules({ ...q(1), settings: undefined }, [], rules), { time_limit: null, multiplier: 1, question_on_phone: true });
  assert.deepEqual(phoneRules(q(1), [], rules), { time_limit: 20, multiplier: 1, question_on_phone: true });
});
test('a question keeps its image, whatever else changes', () => {
  const with_ = setImage(q(2), 'a.png');
  assert.equal(with_.image, 'a.png');
  const entry: Entry = { key: 1, q: with_ };
  assert.equal(changeType(entry, 'true_false', rules).q.image, 'a.png');
  assert.equal(restoreOption(removeOption(with_, 1), 1, 'b', true).image, 'a.png');
  assert.equal(removeSetting(with_, 'time_limit').image, 'a.png');
  assert.equal(JSON.parse(content([entry]))[0].image, 'a.png');
  assert.equal('image' in setImage(with_), false, 'taken away, nothing of it is sent');
  assert.equal(JSON.stringify(setImage(with_)), JSON.stringify(q(2)));
});
test('a new question with only an image is saved', () => {
  const fresh: Entry = { key: 1, q: emptyQuestion(rules), fresh: true };
  assert.equal(content([fresh]), '[]');
  assert.equal(JSON.parse(content([{ ...fresh, q: setImage(fresh.q, 'a.png') }])).length, 1);
});
test('an image that the server lost is marked until another one is chosen', () => {
  const list: Entry[] = [{ key: 1, q: q(1) }, { key: 2, q: setImage(q(1), 'gone.png') }];
  const [first, second] = report(list, content(list), [{ question: 2, code: 'image_missing' }]);
  assert.deepEqual(problems(first, rules), []);
  assert.deepEqual(problems(second, rules), [{ code: 'image_missing' }]);
  assert.equal(isDraft({ code: 'image_missing' }), false);
  assert.match(explain({ code: 'image_missing' }, second.q, rules), /Pilih gambar lain/);
  assert.deepEqual(summary([{ code: 'image_missing' }]), { text: 'Perlu diperbaiki: gambar', blocked: true });
  assert.deepEqual(problems({ ...second, q: setImage(second.q) }, rules), []);
});
