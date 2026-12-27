import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Definition, SettingProblem } from '../../types.ts';
import { applyPreset, change, current, describe, explain, isAbout, isActive, isStored, layout, notUsed, parseNumber, same, valueOf, without } from './values.ts';

const here = new URL('.', import.meta.url);
const file = JSON.parse(readFileSync(new URL('../../../../server/internal/settings/defaults.json', here), 'utf8')) as { groups: { key: string; label: string }[]; settings: Definition[]; presets: { key: string; values: Record<string, unknown> }[] };
const find = (key: string) => file.settings.find((d) => d.key === key)!;

test('a setting that nobody here has heard of is shown, found, described and explained', () => {
  const strange: Definition[] = [
    { key: 'neu.zahl', group: 'time', type: 'int', label: 'Jeda kopi', unit: 'menit', min: 1, max: 9, default: 3, common: true },
    { key: 'neu.wahl', group: 'neu', type: 'enum', label: 'Warna topi', values: [{ value: 'r', label: 'Merah bata' }, { value: 'b', label: 'Biru' }], default: 'b', needs: { key: 'neu.zahl', in: [3] } },
  ];
  const schema = { groups: file.groups, settings: [...file.settings, ...strange] };
  assert.ok(layout(schema).common.includes(strange[0]));
  assert.deepEqual(layout(schema).more.at(-1), { key: '', label: 'Lainnya', settings: [strange[1]] }, 'also in a group without a name');
  assert.deepEqual(layout(schema, 'bata topi').more.map((s) => s.settings), [[strange[1]]]);
  assert.equal(describe(strange[0], 5), '5 menit');
  assert.equal(describe(strange[1], 'r'), '“Merah bata”');
  assert.equal(explain({ setting: 'neu.zahl', code: 'out_of_range' }, schema.settings), 'Isi angka bulat 1 sampai 9 menit.');
  assert.equal(notUsed(strange[1], schema.settings, {}), null);
  assert.equal(notUsed(strange[1], schema.settings, { 'neu.zahl': 4 }), strange[0]);
});

test('the screen names no setting of its own, so a new one never needs new code here', () => {
  const code = readdirSync(here).filter((name) => !name.includes('.test.')).map((name) => readFileSync(new URL(name, here), 'utf8')).join('\n');
  for (const { key } of file.settings) assert.ok(!new RegExp(`['"\`]${key.replaceAll('.', '\\.')}['"\`]`).test(code), key);
});

test('every setting of the server is shown once', () => {
  const { common, more } = layout(file);
  const shown = [...common, ...more.flatMap((s) => s.settings)].map((d) => d.key);
  assert.deepEqual([...shown].sort(), file.settings.map((d) => d.key).sort());
  assert.equal(new Set(shown).size, shown.length);
  assert.ok(more.every((s) => s.key), 'and every group has a name');
});

test('searching looks at names, help and choices, and says what is shown above', () => {
  const keys = (query: string) => layout(file, query).more.flatMap((s) => s.settings.map((d) => d.key));
  assert.ok(keys('  ACAK urutan ').includes('shuffle_questions'));
  assert.ok(keys('peringkat bersama').includes('tie_break'));
  assert.deepEqual(layout(file, 'batas waktu').above.map((d) => d.key), ['time_limit']);
  assert.deepEqual(layout(file, 'xyz'), { common: layout(file).common, more: [], above: [] });
});

test('a value that is the default again is no change', () => {
  const def = find('confidence.levels');
  const turned = (def.default as Record<string, unknown>[]).map(({ label, correct, wrong }) => ({ wrong, correct, label }));
  assert.ok(same(def.default, turned));
  const values = change({}, def, turned.slice(1));
  assert.deepEqual(Object.keys(values), [def.key]);
  assert.deepEqual(change(values, def, turned), {});
  assert.equal(valueOf(def, {}), def.default);
  assert.equal(valueOf(find('time_limit'), { time_limit: null }), null);
  assert.deepEqual(without({ a: 1, b: 2 }, 'a', 'c'), { b: 2 });
});

test('a preset resets the rest, but keeps what the host wrote', () => {
  const warmup = { type: 'true_false', text: 'Siap?', options: ['Ya', 'Tidak'], correct: 1, explanation: '' };
  const mine = { 'time_limit': 60, 'podium.enabled': false, 'discussion.prompt': 'Ayo', 'warmup.question': warmup };
  const own = { 'discussion.prompt': 'Ayo', 'warmup.question': warmup };
  assert.deepEqual(applyPreset(mine, file.settings, {}), own, 'the defaults');
  assert.deepEqual(applyPreset(mine, file.settings, { 'time_limit': null, 'discussion.prompt': 'Bahas' }), { 'time_limit': null, 'discussion.prompt': 'Bahas', 'warmup.question': warmup }, 'its own words win');
  assert.deepEqual(applyPreset({}, file.settings, { 'baru.sekali': 1, 'time_limit': 9 }), { time_limit: 9 }, 'what this page does not know is left out');
  const strange: Definition[] = [{ key: 'neu.text', group: 'time', type: 'text', label: 'x', default: 'a' }, { key: 'neu.zahl', group: 'time', type: 'int', label: 'y', default: 1 }];
  assert.deepEqual(applyPreset({ 'neu.text': 'b', 'neu.zahl': 2 }, strange, {}), { 'neu.text': 'b' }, 'by type, not by key');
});

test('the name and hint of the ID number are words of the host, but asking for it is a rule', () => {
  const mine = { 'join.student_id': 'optional', 'join.student_id_label': 'NIM', 'join.student_id_hint': '' };
  const words = { 'join.student_id_label': 'NIM', 'join.student_id_hint': '' };
  assert.deepEqual(applyPreset(mine, file.settings, {}), words, 'an empty hint is kept too');
  const quick = file.presets.find((p) => p.key === 'quick_test')!.values;
  assert.deepEqual(applyPreset(mine, file.settings, quick), { ...quick, ...words });
  assert.equal(isActive({ ...quick, ...words }, file.settings, quick), true);
  assert.equal(isActive({ ...quick, 'join.student_id': 'optional' }, file.settings, quick), false);
  assert.deepEqual(applyPreset(mine, file.settings, { 'join.student_id': 'required', 'join.student_id_label': 'NISN' }), { ...mine, 'join.student_id': 'required', 'join.student_id_label': 'NISN' }, 'an own preset has its own');
  assert.equal(isStored(mine, file.settings, { 'join.student_id': 'optional' }), false, 'so the preset can still be given them');
});

test('a preset is active when applying it changes nothing', () => {
  const active = (values: Record<string, unknown>) => file.presets.filter((p) => isActive(values, file.settings, p.values)).map((p) => p.key);
  assert.deepEqual(active({}), ['classroom']);
  assert.deepEqual(active({ 'discussion.prompt': 'Ayo' }), ['classroom'], 'with words of the host');
  assert.deepEqual(active({ time_limit: 45 }), []);
  for (const { key, values } of file.presets) {
    const after = applyPreset({ 'time_limit': 45, 'discussion.prompt': 'Ayo' }, file.settings, values);
    assert.deepEqual(active(after), [key]);
    assert.deepEqual(applyPreset(after, file.settings, values), after, 'twice is the same as once');
  }
  const preset = { 'discussion.prompt': 'Bahas' };
  assert.equal(isActive({ 'discussion.prompt': 'Ayo' }, file.settings, preset), false, 'its own words count');
  const levels = [{ label: 'a', correct: 1, wrong: 0 }, { label: 'b', correct: 2, wrong: 0 }], turned = levels.map(({ label, correct, wrong }) => ({ wrong, label, correct }));
  assert.equal(isActive({ 'confidence.levels': turned }, file.settings, { 'confidence.levels': levels }), true, 'in any order of fields');
});

test('a preset holds the same values only with the same words of the host', () => {
  const warmup = { type: 'true_false', text: 'Siap?', options: ['Ya', 'Tidak'], correct: 1, explanation: '' };
  const stored = (values: Record<string, unknown>, preset: Record<string, unknown>) => isStored(values, file.settings, preset);
  for (const mine of [{ 'time_limit': 60, 'discussion.prompt': 'Ayo' }, { 'time_limit': 60, 'warmup.question': warmup }]) {
    assert.equal(isActive(mine, file.settings, { time_limit: 60 }), true);
    assert.equal(stored(mine, { time_limit: 60 }), false, 'active, but it can still be given these words');
    assert.equal(stored(mine, { ...mine }), true);
  }
  assert.equal(stored({ time_limit: 60 }, { 'time_limit': 60, 'discussion.prompt': 'Ayo' }), false);
});

test('texts are compared as the server stores them, and stay as they were typed', () => {
  const prompt = (text: string) => ({ 'discussion.prompt': text });
  const equal = (a: Record<string, unknown>, b: Record<string, unknown>) => {
    const both = [isActive(a, file.settings, b), isStored(a, file.settings, b)];
    assert.equal(both[0], both[1]);
    return both[0];
  };
  const typed = prompt(' Ayo\u00a0 bahas\u200b\ufeff ');
  assert.equal(equal(typed, prompt('Ayo bahas')), true);
  assert.equal(equal(prompt('Ayo bahas'), typed), true, 'on both sides');
  assert.deepEqual(applyPreset(typed, file.settings, {}), typed, 'nothing is changed');
  assert.equal(equal(prompt('Ayobahas'), prompt('Ayo bahas')), false);
  assert.equal(equal(prompt('👩\u200d🏫'), prompt('👩🏫')), false, 'the joiner inside an emoji counts');
  const levels = (label: string) => ({ 'confidence.levels': [{ label, correct: 1, wrong: 0 }, { label: 'b', correct: 2, wrong: 0 }] });
  assert.equal(equal(levels(' Agak  ragu '), levels('Agak ragu')), true);
  assert.equal(equal(levels('Agak ragu'), levels('Ragu')), false);
  assert.equal(isStored(prompt(`${find('discussion.prompt').default} `), file.settings, {}), true, 'the default with a space is the default');
  const question = (text: string) => ({ 'warmup.question': { type: 'true_false', text, options: ['Ya', 'Tidak'], correct: 1, explanation: '' } });
  assert.equal(equal(question('`a  b`'), question('`a b`')), false, 'spaces in a question count');
});

test('numbers as people type them', () => {
  for (const [text, want] of [['30', 30], [' 1.000 ', 1000], ['−800', -800], ['-800', -800], ['+400', 400], ['-0', 0], ['', ''], ['-', '-'], ['1.5', '1.5'], ['1.0000', '1.0000'], ['12a', '12a'], ['99999999999', '99999999999']] as const)
    assert.ok(Object.is(parseNumber(text), want), text);
});

test('defaults in words', () => {
  const words = Object.fromEntries(file.settings.map((d) => [d.key, describe(d, d.default)]));
  assert.equal(words['time_limit'], '30 detik');
  assert.equal(words['auto_advance'], 'Mati');
  assert.equal(words['confidence.enabled'], 'nyala');
  assert.equal(words['confidence.levels'], 'Ragu 400/0, Cukup yakin 700/−200, Yakin 1.000/−800');
  for (const def of file.settings) assert.ok(words[def.key] || def.type === 'question', def.key);
});

test('a problem counts until its value, or the other one of the pair, is changed', () => {
  const pair: SettingProblem = { setting: 'a', other: 'b', code: 'above_other' };
  const reported = { sent: { a: 9, b: 5, c: '' }, problems: [pair, { setting: 'c', code: 'number_invalid' }] };
  assert.equal(current(reported, { a: 9, b: 5, c: '' }).length, 2);
  assert.deepEqual(current(reported, { a: 9, b: 10, c: '' }).map((p) => p.setting), ['c']);
  assert.deepEqual(current(reported, { a: 9, b: 5 }), [pair]);
});

test('advice is only for the value it is about, not for one that was refused', () => {
  const reported = { sent: { a: 9, b: 5, c: 1 }, problems: [{ setting: 'a', other: 'b', code: 'above_other' }] };
  assert.equal(isAbout(reported, { a: 9, b: 5, c: 1 }, 'c'), true);
  assert.equal(isAbout(reported, { a: 9, b: 5, c: 1 }, 'd'), true, 'a default');
  assert.equal(isAbout(reported, { a: 9, b: 5, c: 2 }, 'c'), false, 'changed since');
  assert.equal(isAbout(reported, { a: 9, b: 5, c: 1 }, 'a'), false, 'refused');
  assert.equal(isAbout(reported, { a: 9, b: 10, c: 1 }, 'a'), false, 'refused, and only the other one was changed since');
});

test('every problem has words', () => {
  const say = (setting: string, code: string, other?: string) => explain({ setting, code, other }, file.settings);
  assert.equal(say('points.wrong', 'number_invalid'), 'Isi angka bulat −5.000 sampai 5.000 poin.');
  assert.equal(say('confidence.levels', 'levels_count'), 'Perlu 2 sampai 4 tingkat.');
  assert.equal(say('confidence.levels', 'label_too_long'), 'Terlalu panjang. Paling banyak 24 karakter.');
  assert.equal(say('discussion.prompt', 'text_too_long'), 'Terlalu panjang. Paling banyak 200 karakter.');
  assert.equal(say('discussion.suggest_min', 'above_other', 'discussion.suggest_max'), 'Tidak boleh lebih besar dari “Sarankan diskusi sampai”.');
  for (const code of ['correct_missing', 'text_missing', 'text_too_long']) assert.match(say('warmup.question', code), /^Lengkapi soal/);
  assert.match(say('gone', 'setting_unknown'), /^Pengaturan ini tidak dikenal/);
  assert.match(say('time_limit', 'brand_new_code'), /^Nilai ini belum bisa disimpan/);
});
