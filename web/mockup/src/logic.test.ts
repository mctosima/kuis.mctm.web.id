import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, isDraft, limits, move, removeOption, type Question } from './logic.ts';

const q = (correct: number): Question => ({ type: 'multiple_choice', text: 'x', options: ['a', 'b', 'c'], correct, explanation: '', settings: { time_limit: 20 } });

test('removing the correct option leaves none marked', () => {
  const next = removeOption(q(2), 1);
  assert.equal(next.correct, 0);
  assert.deepEqual(next.options, ['a', 'c']);
  assert.deepEqual(next.settings, { time_limit: 20 });
  assert.deepEqual(check(next), [{ code: 'correct_missing' }]);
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
test('move', () => {
  assert.deepEqual(move([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
  assert.deepEqual(move([1, 2, 3, 4], 3, 0), [4, 1, 2, 3]);
});
test('too long is not a draft, and an emoji is one character', () => {
  assert.deepEqual(check({ ...q(1), text: '🤠'.repeat(limits.text) }), []);
  const [issue] = check({ ...q(1), text: 'a'.repeat(limits.text + 1) });
  assert.equal(issue.code, 'text_too_long');
  assert.equal(isDraft(issue), false);
});
