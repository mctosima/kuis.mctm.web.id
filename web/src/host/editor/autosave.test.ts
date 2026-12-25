import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { type Answer, Autosave, nextSave, pace, type Situation } from './autosave.ts';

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

/** The rules of the real server: it knows a revision, and accepts a repeat. `mood` decides what happens to the next save. */
function setup(stored = 'a') {
  mock.timers.enable({ apis: ['setTimeout'] });
  let time = 0;
  const server = { stored, mood: 'ok' as 'ok' | 'never arrives' | 'answer lost' | { reason: string; edit?: boolean }, sent: [] as string[], closing: [] as boolean[], hold: false, release: () => {} };
  const send = async (content: string, revision: string, closing: boolean): Promise<Answer> => {
    server.sent.push(content);
    server.closing.push(closing);
    if (server.hold) await new Promise<void>((go) => (server.release = go));
    if (typeof server.mood === 'object') return { kind: 'refused', ...server.mood };
    if (server.mood === 'never arrives') return { kind: 'lost', reason: 'offline' };
    if (server.stored !== revision.slice(1) && server.stored !== content) return { kind: 'refused', reason: 'quiz_changed' };
    server.stored = content;
    return server.mood === 'answer lost' ? { kind: 'lost', reason: 'offline' } : { kind: 'saved', revision: `r${content}` };
  };
  const auto = new Autosave(stored, `r${stored}`, send, () => time);
  auto.wake();
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  const wait = async (ms: number) => {
    for (let left = ms; left > 0; left -= 100) {
      time += 100;
      mock.timers.tick(100);
      await settle();
    }
  };
  return { auto, server, wait, settle, type: (text: string) => auto.edit(text, false), end: () => { auto.sleep(false); mock.timers.reset(); } };
}
const scene = (name: string, run: (s: ReturnType<typeof setup>) => Promise<void>) =>
  test(name, async () => {
    const all = setup();
    try { await run(all); } finally { all.end(); }
  });

scene('nothing is sent without a change', async ({ server, wait, auto }) => {
  await wait(60_000);
  assert.deepEqual([server.sent, auto.status.dirty], [[], false]);
});
scene('what is typed during a save goes next', async ({ auto, server, type, wait, settle }) => {
  server.hold = true;
  type('ab');
  await wait(2_000);
  type('abc');
  server.hold = false;
  server.release();
  await settle();
  assert.equal(auto.status.dirty, true);
  await wait(6_000);
  assert.deepEqual([server.sent, server.stored, auto.status.dirty], [['ab', 'abc'], 'abc', false]);
});
scene('a save whose answer got lost is repeated before anything newer', async ({ auto, server, type, wait }) => {
  server.mood = 'answer lost';
  type('ab');
  await wait(2_000);
  assert.deepEqual([server.stored, auto.status.failures, auto.status.reason], ['ab', 1, 'offline']);
  type('abc');
  server.mood = 'ok';
  await wait(20_000);
  assert.deepEqual([server.sent, server.stored, auto.status.stop, auto.status.failures], [['ab', 'ab', 'abc'], 'abc', null, 0]);
});
scene('undoing a change whose save got lost is not mistaken for saved', async ({ auto, server, type, wait }) => {
  server.mood = 'answer lost';
  type('ab');
  await wait(2_000);
  type('a');
  assert.equal(auto.status.dirty, true, 'the server has "ab"');
  server.mood = 'ok';
  await wait(20_000);
  assert.deepEqual([server.stored, auto.status.dirty], ['a', false]);
});
scene('another window that saves between a lost answer and its repeat is not overwritten', async ({ auto, server, type, wait }) => {
  server.mood = 'answer lost';
  type('ab');
  await wait(2_000);
  server.stored = 'other';
  server.mood = 'ok';
  await wait(60_000);
  assert.deepEqual([server.stored, auto.status.stop, server.sent.length], ['other', 'quiz_changed', 2]);
  type('abc');
  await wait(60_000);
  assert.equal(server.sent.length, 2, 'typing does not start it again');
});
scene('after logging in again, the host continues it', async ({ auto, server, type, wait, settle }) => {
  server.mood = { reason: 'login_required' };
  type('ab');
  await wait(60_000);
  assert.deepEqual([server.sent.length, auto.status.stop], [1, 'login_required']);
  auto.retry();
  await settle();
  assert.equal(auto.status.stop, 'login_required', 'still not logged in');
  server.mood = 'ok';
  auto.retry();
  await settle();
  assert.deepEqual([server.stored, auto.status.stop, auto.status.dirty], ['ab', null, false]);
});
scene('content that is refused is sent again only after a change', async ({ auto, server, type, wait }) => {
  server.mood = { reason: 'quiz_too_large', edit: true };
  type('abcdef');
  await wait(60_000);
  assert.deepEqual([server.sent.length, auto.status.stop], [1, 'quiz_too_large']);
  server.mood = 'ok';
  type('abc');
  assert.equal(auto.status.stop, null);
  await wait(6_000);
  assert.equal(server.stored, 'abc');
});
scene('blocked content waits, and is saved once it is fixed', async ({ auto, server, wait, type }) => {
  auto.edit('too long', true);
  auto.hurry(true);
  await wait(60_000);
  assert.deepEqual(server.sent, []);
  type('ok');
  await wait(2_000);
  assert.equal(server.stored, 'ok');
});
scene('leaving the page does not wait', async ({ auto, server, type, wait, settle }) => {
  type('ab');
  auto.hurry(true);
  await settle();
  type('abc');
  auto.hurry(false); // within the usual gap
  await settle();
  assert.deepEqual([server.sent, server.closing], [['ab', 'abc'], [true, false]]);
  server.hold = true;
  type('abcd');
  auto.hurry(false);
  await settle();
  type('abcde');
  auto.hurry(false); // one is on its way already
  server.hold = false;
  server.release();
  await settle();
  await wait(100);
  assert.deepEqual([server.stored, auto.status.dirty], ['abcde', false]);
});
scene('hidden during a save: the newer text goes as soon as the answer is there', async ({ auto, server, type, settle, wait }) => {
  server.hold = true;
  type('ab');
  auto.hurry(false);
  await settle();
  type('abc');
  auto.hurry(true);
  server.hold = false;
  server.release();
  await settle();
  assert.deepEqual([server.sent, server.closing, server.stored], [['ab', 'abc'], [false, true], 'abc']);
  auto.shown();
  type('abcd');
  await settle();
  assert.equal(server.sent.length, 2, 'in view again, the usual pauses are back');
  await wait(6_000);
  assert.deepEqual([server.closing.at(-1), server.stored], [false, 'abcd']);
});
scene('hidden after a lost answer: the old text is repeated and the newer one follows at once', async ({ auto, server, type, settle, wait }) => {
  server.mood = 'answer lost';
  type('ab');
  await wait(2_000);
  type('abc');
  server.mood = 'ok';
  auto.hurry(true);
  await settle();
  assert.deepEqual([server.sent, server.closing, auto.status.dirty], [['ab', 'ab', 'abc'], [false, true, true], false]);
});
scene('hidden without a connection: no storm of attempts', async ({ auto, server, type, settle }) => {
  server.mood = 'never arrives';
  type('ab');
  auto.hurry(true);
  await settle();
  assert.equal(server.sent.length, 1);
});
scene('leaving without saving also stops what would follow a running save', async ({ auto, server, type, settle }) => {
  server.hold = true;
  type('ab');
  auto.hurry(true);
  await settle();
  type('abc');
  auto.sleep(false);
  server.hold = false;
  server.release();
  await settle();
  assert.deepEqual(server.sent, ['ab']);
});
scene('leaving without saving sends nothing more', async ({ auto, server, type, wait }) => {
  type('ab');
  auto.sleep(false);
  auto.hurry(true);
  await wait(60_000);
  assert.deepEqual(server.sent, []);
});
scene('gone from the page and back, as React StrictMode does', async ({ auto, server, type, wait }) => {
  auto.sleep(true);
  auto.wake();
  assert.deepEqual(server.sent, []);
  type('ab');
  auto.sleep(true); // the last change is not lost
  auto.wake();
  await wait(10_000);
  assert.deepEqual(server.sent, ['ab']);
});
scene('the page moves to another quiz, and keeps what was typed since', async ({ auto, server, type, wait }) => {
  server.stored = 'other';
  type('ab');
  await wait(2_000);
  assert.equal(auto.status.stop, 'quiz_changed');
  type('abc');
  server.stored = 'ab'; // the new quiz, saved by copy.ts
  auto.adopt('ab', 'rab');
  assert.deepEqual([auto.status.stop, auto.status.dirty], [null, true]);
  await wait(6_000);
  assert.deepEqual([server.stored, auto.status.dirty], ['abc', false]);
});
scene('the newest version replaces what is on the page', async ({ auto, server, type, wait }) => {
  server.stored = 'other';
  type('ab');
  await wait(2_000);
  auto.adopt('other', 'rother', 'other');
  await wait(60_000);
  assert.deepEqual([server.sent, server.stored, auto.status.dirty], [['ab'], 'other', false]);
});
