import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Call, copier } from './copy.ts';

/** A small server. `fails` says what happens to each request in turn: undefined works, "lost" works without an answer, anything else is an error. */
function setup(fails: (string | undefined)[], max = 100, phone: (id: number, settings: unknown) => object | undefined = () => undefined, own: string[] = []) {
  const quizzes: { id: number; title: string; content: string; settings?: unknown }[] = [{ id: 1, title: 'Graf', content: '["lama"]', settings: { time_limit: 60 } }];
  const log: string[] = [];
  const call = (async (path: string, method = 'GET', body?: Record<string, unknown>) => {
    log.push(method);
    const fail = fails.shift();
    if (fail && fail !== 'lost') throw { kind: fail };
    const quiz = quizzes.find((q) => path === `/api/quizzes/${q.id}/questions`);
    let answer: unknown;
    if (path === '/api/quizzes' && method === 'GET') answer = { quizzes: quizzes.map(({ id, title, content }) => ({ id, title, questions: JSON.parse(content).length, unfinished: 0 })), title_max: max };
    else if (method === 'POST') quizzes.push((answer = { id: quizzes.length + 1, title: body!.title as string, content: '[]', settings: quizzes.find((q) => q.id === body!.settings_from)?.settings ?? body!.settings }) as (typeof quizzes)[0]);
    else if (!quiz) throw { kind: 'quiz_not_found' };
    else if (method === 'GET') answer = { revision: quiz.content, phone: phone(quiz.id, quiz.settings), host: 7, images: { url: '/media/' } };
    else {
      const sent = JSON.stringify(body!.questions);
      const issues = (body!.questions as { image?: string }[]).flatMap(({ image }, i) => (image && !own.includes(image) ? [{ question: i + 1, code: 'image_unknown' }] : []));
      if (issues.length) throw { kind: 'questions_invalid', issues: [{ question: 1, code: 'text_missing' }, ...issues] };
      if (quiz.content !== body!.revision && quiz.content !== sent) throw { kind: 'quiz_changed' };
      quiz.content = sent;
      answer = { revision: sent };
    }
    if (fail === 'lost') throw { kind: 'offline' };
    return answer;
  }) as Call;
  const run = copier(call);
  const copy = (title: string, content: string) => run(title, content, { id: 1, settings: { time_limit: 45 } });
  return { copy, quizzes, log };
}
const kind = (want: string) => (p: unknown) => (p as { kind: string }).kind === want;

test('makes a quiz with the questions, and leaves the old one alone', async () => {
  const { copy, quizzes, log } = setup([]);
  assert.deepEqual(await copy('Graf', '["baru"]'), { id: 2, title: 'Salinan Graf', revision: '["baru"]', content: '["baru"]', leftOut: [], phone: undefined, host: 7, images: { url: '/media/' } });
  assert.deepEqual(quizzes.map((q) => q.content), ['["lama"]', '["baru"]']);
  assert.deepEqual(log, ['GET', 'POST', 'GET', 'PUT']);
  assert.deepEqual(quizzes[1].settings, { time_limit: 60 }, 'with the settings that the quiz has now');
});
test('the settings that came with the questions are used when the quiz itself is gone', async () => {
  const { copy, quizzes } = setup([]);
  quizzes.shift();
  quizzes.push({ id: 9, title: 'Lain', content: '[]' });
  const made = await copy('Graf', '["a"]');
  assert.deepEqual(quizzes.find((q) => q.id === made.id)?.settings, { time_limit: 45 });
});
test('never makes a second quiz, whichever step failed', async () => {
  for (const how of ['lost', 'offline', 'failed', 'login_required']) for (let step = 0; step < 4; step++) {
    const { copy, quizzes } = setup([...Array(step).fill(undefined), how]);
    await assert.rejects(copy('Graf', '["satu"]'));
    const made = await copy('Graf', '["dua"]');
    assert.equal(quizzes.length, 2, `${how} at step ${step + 1}`);
    assert.equal(quizzes[1].content, made.content);
    assert.deepEqual(quizzes[1].settings, { time_limit: 60 });
    assert.equal(made.content, step === 3 && how !== 'login_required' ? '["satu"]' : '["dua"]', 'a save that may have worked is repeated as it was');
  }
});
test('brings the phone rules of the new quiz, also after a retry', async () => {
  const phone = (id: number) => ({ time_limit: id, multiplier: 1, question_on_phone: true });
  assert.deepEqual((await setup([], 100, phone).copy('Graf', '["a"]')).phone, phone(2));
  for (const how of ['lost', 'offline', 'login_required']) for (let step = 0; step < 4; step++) {
    const { copy } = setup([...Array(step).fill(undefined), how], 100, phone);
    await assert.rejects(copy('Graf', '["a"]'));
    assert.deepEqual((await copy('Graf', '["a"]')).phone, phone(2), `${how} at step ${step + 1}`);
  }
  const { copy, quizzes } = setup([undefined, undefined, undefined, 'offline'], 100, phone);
  await assert.rejects(copy('Graf', '["a"]'));
  quizzes[1].id = 99; // deleted in another window, so another one is made
  assert.deepEqual((await copy('Graf', '["a"]')).phone, phone(3));
});
test('the phone rules are those of the settings in the copy, also after a retry', async () => {
  const phone = (_: number, settings: unknown) => settings as object;
  for (const gone of [false, true]) for (const how of ['', 'lost', 'offline', 'login_required']) for (let step = 0; step < 4; step++) {
    const { copy, quizzes } = setup([...Array(step).fill(undefined), how || undefined], 100, phone);
    if (gone) quizzes[0].id = 99; // so what the page knows is used: 45
    if (how) await assert.rejects(copy('Graf', '["a"]'));
    const made = await copy('Graf', '["a"]');
    assert.deepEqual(made.phone, { time_limit: gone ? 45 : 60 }, `${how} at step ${step + 1}, gone: ${gone}`);
    assert.deepEqual(made.phone, quizzes.find((q) => q.id === made.id)?.settings);
  }
});
test('the title stays within the maximum', async () => {
  const { copy } = setup([], 12);
  assert.equal((await copy('🤠🤠🤠 Graf', '[]')).title, 'Salinan 🤠🤠🤠');
});
test('too many quizzes: nothing is made, and it works after one is deleted', async () => {
  const { copy, quizzes } = setup([undefined, 'quiz_limit']);
  await assert.rejects(copy('Graf', '["a"]'), kind('quiz_limit'));
  quizzes.push({ id: 7, title: 'Salinan Graf', content: '[]' }); // the host's own, not from here
  assert.notEqual((await copy('Graf', '["a"]')).id, 7);
});
test('a new quiz that was used or deleted in another window is left alone', async () => {
  for (const change of [(q: { content: string }[]) => (q[1].content = '["milik jendela lain"]'), (q: { content: string }[]) => (q[1] = { id: 99, title: '', content: '["milik jendela lain"]' } as never)]) {
    const { copy, quizzes } = setup([undefined, undefined, undefined, 'offline']);
    await assert.rejects(copy('Graf', '["a"]'));
    change(quizzes);
    const made = await copy('Graf', '["a"]');
    assert.equal(quizzes[1].content, '["milik jendela lain"]');
    assert.equal(quizzes.find((q) => q.id === made.id)?.content, '["a"]');
  }
});
test('stored without an answer, then logged out: what is typed meanwhile makes no second copy', async () => {
  const { copy, quizzes } = setup([undefined, undefined, undefined, 'lost', 'login_required']);
  await assert.rejects(copy('Graf', '["a"]'));
  await assert.rejects(copy('Graf', '["ab"]'), kind('login_required'));
  const made = await copy('Graf', '["abc"]');
  assert.deepEqual([quizzes.length, made.content, quizzes[1].content], [2, '["a"]', '["a"]'], 'the editor saves the rest');
});
test('questions that the server refuses are not repeated, also after a lost answer', async () => {
  const { copy, quizzes } = setup([undefined, undefined, undefined, 'offline', 'questions_invalid']);
  await assert.rejects(copy('Graf', '["buruk"]'));
  await assert.rejects(copy('Graf', '["buruk"]'), kind('questions_invalid'));
  assert.equal((await copy('Graf', '["baik"]')).content, '["baik"]');
  assert.equal(quizzes.length, 2);
});
test('images that this account does not have are left out and named, whichever step failed', async () => {
  const sent = JSON.stringify([{ text: 'a', image: 'ani' }, { text: 'b', image: 'mine' }, { text: 'c' }, { image: 'ani', text: 'd' }]);
  const kept = JSON.stringify([{ text: 'a' }, { text: 'b', image: 'mine' }, { text: 'c' }, { text: 'd' }]);
  for (const how of ['', 'lost', 'offline', 'login_required']) for (let step = 0; step < 5; step++) {
    const { copy, quizzes } = setup([...Array(step).fill(undefined), how || undefined], 100, undefined, ['mine']);
    const made = await copy('Graf', sent).catch(() => copy('Graf', sent));
    assert.deepEqual([made.leftOut, made.content, quizzes.length, quizzes[1].content], [['ani', 'ani'], kept, 2, kept], `${how} at step ${step + 1}`);
  }
  const { copy } = setup([], 100, undefined, ['mine', 'ani']);
  assert.deepEqual((({ leftOut, content }) => [leftOut, content])(await copy('Graf', sent)), [[], sent], 'the same account keeps them all');
});
