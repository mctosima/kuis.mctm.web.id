import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Call } from '../editor/copy.ts';
import { settingsCopier } from './copy.ts';

/** A small server. `fails` says what happens to each request in turn: undefined works, "lost" works without an answer, anything else is an error. */
function setup(fails: (string | undefined)[]) {
  const quizzes: { id: number; title: string; questions: number; settings: unknown }[] = [{ id: 1, title: 'Graf', questions: 3, settings: { milik: 'lain' } }];
  let last = 1;
  const call = (async (path: string, method = 'GET', body?: Record<string, unknown>) => {
    const fail = fails.shift();
    if (fail && fail !== 'lost') throw { kind: fail };
    let answer: unknown;
    if (path === '/api/quizzes' && method === 'GET') answer = { quizzes: structuredClone(quizzes), title_max: 100 };
    else if (method === 'POST') {
      const source = quizzes.find((q) => q.id === body!.from);
      if (body!.from !== undefined && !source) throw { kind: 'quiz_not_found' };
      quizzes.push((answer = { id: ++last, title: body!.title as string, questions: source?.questions ?? 0, settings: body!.settings }) as (typeof quizzes)[0]);
    } else {
      const quiz = quizzes.find((q) => path === `/api/quizzes/${q.id}/settings`);
      if (!quiz) throw { kind: 'quiz_not_found' };
      answer = { revision: 'r', values: quiz.settings };
    }
    if (fail === 'lost') throw { kind: 'offline' };
    return answer;
  }) as Call;
  return { copy: settingsCopier(call), quizzes };
}

test('a copy has the same questions and the settings on the page', async () => {
  const { copy, quizzes } = setup([]);
  const made = await copy('Graf', 1, { a: 1 });
  assert.deepEqual([made.id, made.title, made.questions, made.state.values], [2, 'Salinan Graf', 3, { a: 1 }]);
  assert.deepEqual(quizzes[0].settings, { milik: 'lain' });
});
test('never makes a second quiz, whichever step failed', async () => {
  for (const how of ['lost', 'offline', 'failed', 'login_required']) for (let step = 0; step < 3; step++) {
    const { copy, quizzes } = setup([...Array(step).fill(undefined), how]);
    await assert.rejects(copy('Graf', 1, { a: 1 }));
    const made = await copy('Graf', 1, { a: 2 });
    assert.deepEqual([quizzes.length, made.id], [2, 2], `${how} at step ${step + 1}`);
    assert.deepEqual(made.state.values, quizzes[1].settings, 'the page saves the rest');
  }
});
test('without the quiz the settings are saved alone', async () => {
  const { copy, quizzes } = setup([]);
  quizzes.length = 0;
  const made = await copy('Graf', 1, { a: 1 });
  assert.deepEqual([made.questions, made.state.values, quizzes.length], [0, { a: 1 }, 1]);
});
