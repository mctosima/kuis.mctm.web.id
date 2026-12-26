import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { studentIdAgain, studentIdProblem } from './studentId.ts';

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

test('an ID number goes along again only to the quiz that asked for it', () => {
  assert.equal(studentIdAgain('111111', '111111', null, '007'), '007', 'the name was taken');
  assert.equal(studentIdAgain('111111', '111111', null, ''), '', 'also when it was left empty');
  assert.equal(studentIdAgain('222222', '111111', null, '007'), undefined);
  assert.equal(studentIdAgain('222222', '111111', '007', undefined), undefined);
  assert.equal(studentIdAgain('111111', '111111', ' 008 ', '007'), '008', 'changed before going back');
  assert.equal(studentIdAgain('111111', '111111', '', '007'), undefined, 'emptied, so the server asks');
  assert.equal(studentIdAgain('111111', undefined, null, undefined), undefined);
});

test('only code and token are remembered on the phone', () => {
  const here = new URL('.', import.meta.url);
  const code = readdirSync(here).filter((name) => !name.includes('.test.')).map((name) => readFileSync(new URL(name, here), 'utf8')).join('\n');
  assert.deepEqual([...new Set(code.match(/(saved(Here)?\.set\(.*?\)|(local|session)Storage)/g))].sort(), ['saved.set(KEY, null)', 'saved.set(KEY, { code, token })']);
});
