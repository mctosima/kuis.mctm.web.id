import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextSave, pace, type Situation } from './autosave.ts';
import { removeOption, restoreOption, type Question } from './logic.ts';

const s: Situation = { dirty: true, saving: false, stopped: false, failures: 0, lastEdit: 100_000, firstEdit: 100_000, left: false, lastStart: 0, lastFailure: 0 };
test('waits for a pause in typing', () => assert.equal(nextSave(s, 100_500), pace.pause - 500));
test('leaving a field saves at once, but not twice within the gap', () => {
  assert.equal(nextSave({ ...s, left: true }, 100_500), 0);
  assert.equal(nextSave({ ...s, left: true, lastStart: 99_000 }, 100_500), 3_500);
});
test('someone who never stops typing is saved too', () => assert.equal(nextSave({ ...s, lastEdit: 114_900 }, 115_000), 0));
test('never two at once, and nothing when saved or stopped', () => {
  for (const change of [{ saving: true }, { stopped: true }, { dirty: false }]) assert.equal(nextSave({ ...s, left: true, ...change }, 200_000), null);
});
test('growing pauses that typing does not shorten', () => {
  const waits = [1, 2, 3, 4, 5, 9].map((failures) => nextSave({ ...s, left: true, failures, lastFailure: 100_000 }, 100_000));
  assert.deepEqual(waits, [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]);
});
test('a removed option comes back where it was, with its mark', () => {
  const q: Question = { type: 'multiple_choice', text: 'x', options: ['a', 'b', 'c'], correct: 2, explanation: '' };
  for (const i of [0, 1, 2]) for (const correct of [0, 1, 2, 3]) {
    const before = { ...q, correct };
    assert.deepEqual(restoreOption(removeOption(before, i), i, q.options[i], correct === i + 1), before);
  }
  const marked = { ...removeOption(q, 1), correct: 2 }; // "c" was marked in the meantime
  const back = restoreOption(marked, 1, 'b', true);
  assert.equal(back.options[back.correct - 1], 'c');
});
