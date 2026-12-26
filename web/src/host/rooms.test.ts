import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseRoom, findRoom, keepRoom, MAX_ROOMS, readRooms, type Room, type Verdict, without } from './rooms.ts';

const room = (code: string): Room => ({ type: 'host', code, token: `t${code}`, joinUrl: '' });
const codes = (rooms: Room[]) => rooms.map((r) => r.code).join('');
const all = [...'abcde'].map(room);

test('reads a list, the single room of an older version, and nothing else', () => {
  assert.equal(codes(readRooms(all)), 'abcde');
  assert.equal(codes(readRooms(room('a'))), 'a');
  for (const kept of [null, 'x', 3, {}, [null, 'x', {}]]) assert.deepEqual(readRooms(kept), []);
});

test('a chosen room comes first, and a running one keeps its place or comes last', () => {
  assert.equal(all.length, MAX_ROOMS);
  assert.equal(codes(chooseRoom(all, room('c'))), 'cabde');
  assert.equal(codes(chooseRoom(all, room('x'))), 'xabcd');
  assert.equal(codes(keepRoom(all, room('c'))), 'abcde');
  assert.equal(codes(keepRoom(all, room('x'))), 'abcdx');
  assert.equal(codes(without(all, room('c'))), 'abde');
});

test('offers the first room that can go on, and forgets only those that are over', async () => {
  const find = async (verdicts: Record<string, Verdict>) => {
    let rooms = ['a', 'b', 'c'].map(room);
    const found = await findRoom(() => rooms, async (r) => verdicts[r.code], (r) => (rooms = without(rooms, r)));
    return [found?.code ?? null, codes(rooms)];
  };
  assert.deepEqual(await find({ a: 'running' }), ['a', 'abc']);
  assert.deepEqual(await find({ a: 'other', b: 'over', c: 'running' }), ['c', 'ac']);
  assert.deepEqual(await find({ a: 'other', b: null }), ['b', 'abc']);
  assert.deepEqual(await find({ a: 'other', b: 'over', c: 'other' }), [null, 'ac']);
});

test('sees what other windows change while the server is asked', async () => {
  let rooms = [room('a')];
  const found = await findRoom(() => rooms, async (r) => {
    if (r.code === 'a') rooms = [room('b')]; // a is over, and b was opened
    return 'running';
  }, () => {});
  assert.equal(found?.code, 'b');
});
