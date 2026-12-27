import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Uploads } from './uploads.ts';

/** Uploads that end when the test says so. */
function start() {
  const landed: string[] = [];
  const uploads = new Uploads((question, image) => landed.push(`${question}: ${image}`));
  const send = (question: number) => {
    const work = Promise.withResolvers<string>();
    let times = 0;
    const done = uploads.start(question, () => (times++, work.promise));
    return { done: (image: string) => (work.resolve(image), done), fail: (kind: string) => (work.reject({ kind }), done), times: () => times };
  };
  return { uploads, landed, send };
}

test('each image lands on its own question, in whatever order they arrive', async () => {
  const { uploads, landed, send } = start();
  const [first, second] = [send(1), send(2)];
  assert.deepEqual([...uploads.all.keys()], [1, 2]);
  await second.done('b');
  await first.done('a');
  assert.deepEqual(landed, ['2: b', '1: a']);
  assert.equal(uploads.all.size, 0);
});

test('an image is on its way until it has landed, so a page that is being left never misses it', async () => {
  let during: boolean | undefined;
  const uploads: Uploads = new Uploads(() => (during = uploads.all.has(1)));
  await uploads.start(1, async () => 'a');
  assert.deepEqual([during, uploads.all.has(1)], [true, false]);
});

test('an image that was cancelled or replaced meanwhile never lands', async () => {
  const { uploads, landed, send } = start();
  const [old, newer, cancelled] = [send(1), send(1), send(2)];
  uploads.cancel(2);
  await newer.done('new');
  await old.done('old');
  await cancelled.done('x');
  assert.deepEqual(landed, ['1: new']);

  const late = send(1);
  const next = send(1);
  await late.fail('offline');
  assert.equal(uploads.all.get(1)?.failed, null, 'the failure of the old one says nothing about the new one');
  uploads.clear();
  await next.done('y');
  assert.deepEqual(landed, ['1: new']);
});

test('a failure stays with its question, and can be tried again when that can help', async () => {
  const { uploads, landed, send } = start();
  const one = send(1);
  await one.fail('offline');
  assert.equal(uploads.all.get(1)?.failed, 'offline');
  uploads.all.get(1)!.again!();
  assert.equal(uploads.all.get(1)?.failed, null);
  assert.equal(one.times(), 2);
  await send(2).fail('image_unreadable');
  assert.equal(uploads.all.get(2)?.again, undefined);
  assert.deepEqual(landed, []);
});

test('after logging in again, only what was refused because of the account goes again', async () => {
  const { uploads, send } = start();
  const kinds = ['login_required', 'not_host', 'other_account', 'offline', 'image_type'];
  const sent = kinds.map((_, i) => send(i));
  await Promise.all(sent.map((one, i) => one.fail(kinds[i])));
  sent.push(send(9)); // still on its way
  uploads.loggedIn();
  assert.deepEqual(sent.map((one) => one.times()), [2, 2, 2, 1, 1, 1]);
});
