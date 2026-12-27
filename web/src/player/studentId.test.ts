import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { studentIdAgain, studentIdProblem, visible } from './studentId.ts';

test('an ID number is checked as the server does', () => {
  const required = { required: true, max: 5 };
  const optional = { required: false, max: 5 };
  assert.equal(studentIdProblem('  ', required), 'student_id_missing');
  assert.equal(studentIdProblem('  ', optional), null);
  assert.equal(studentIdProblem(' 00A1 ', required), null);
  assert.equal(studentIdProblem('0 \t 123', required), null, 'spaces count once');
  assert.equal(studentIdProblem('012345', optional), 'student_id_too_long');
  assert.equal(studentIdProblem('😀😀😀😀😀', required), null, 'characters, not bytes');
  assert.equal(studentIdProblem('\u200b', required), 'student_id_missing', 'a zero-width space alone is empty');
  assert.equal(studentIdProblem('\u200b', optional), null);
  assert.equal(studentIdProblem('123\u200b45\ufeff', required), null, 'what cannot be seen does not count');
  assert.equal(studentIdProblem('0 \u200b \u00a0\u0085123', required), null, 'also between spaces');
});

const ani = { code: '111111', name: 'Ani' };
const budi = { ...ani, name: 'Budi' };

test('an ID number goes along again only to the quiz that asked for it', () => {
  const other = { ...ani, code: '222222' };
  assert.equal(studentIdAgain(budi, ani, 'name_taken', null, '007'), '007', 'the name was taken');
  assert.equal(studentIdAgain(budi, ani, 'name_invalid', null, '007'), '007');
  assert.equal(studentIdAgain(budi, ani, 'name_taken', null, ''), '', 'also when it was left empty');
  assert.equal(studentIdAgain(other, ani, 'name_taken', null, '007'), undefined);
  assert.equal(studentIdAgain(other, ani, null, '007', undefined), undefined);
  assert.equal(studentIdAgain(budi, ani, null, ' 008 ', '007'), '008', 'changed before going back');
  assert.equal(studentIdAgain(ani, ani, null, '', '007'), undefined, 'emptied, so the server asks');
  assert.equal(studentIdAgain(ani, null, null, null, undefined), undefined);
});

test('an ID number never goes along with the name of the next player on this phone', () => {
  for (const error of ['locked', 'late_blocked', 'game_full', 'server_full', 'too_many_codes', 'not_found', 'finished', null]) {
    assert.equal(studentIdAgain(budi, ani, error, null, '007'), undefined, String(error));
    assert.equal(studentIdAgain(ani, ani, error, null, '007'), '007', `${error}, tried again by the same player`);
  }
});

test('what is sent stays small, however much was pasted', () => {
  const pasted = `00${' '.repeat(2000)}7${'\u200b'.repeat(2000)}`;
  assert.equal(visible(pasted), '00 7');
  assert.equal(studentIdAgain(ani, ani, null, pasted, undefined), '00 7');
  assert.equal(studentIdAgain(ani, ani, null, '1'.repeat(41), undefined), '1'.repeat(41), 'the server says that it is too long');
  assert.equal(studentIdAgain(ani, ani, null, '1'.repeat(3000), undefined), undefined, 'the server could not even read it');
});

test('only code and token are remembered on the phone', () => {
  const here = new URL('.', import.meta.url);
  const code = readdirSync(here).filter((name) => !name.includes('.test.')).map((name) => readFileSync(new URL(name, here), 'utf8')).join('\n');
  assert.deepEqual([...new Set(code.match(/(saved(Here)?\.set\(.*?\)|(local|session)Storage)/g))].sort(), ['saved.set(KEY, null)', 'saved.set(KEY, { code, token })']);
});
