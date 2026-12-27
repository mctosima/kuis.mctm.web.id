import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Report } from '../../types.ts';
import { cell, fileName, inOrder, toCsv } from './csv.ts';

const player = (name: string, student_id?: string) => ({ name, student_id, correct: 1, blank: 1, points: -400, marks: ['x+', '-'] });
const question = (number: number, rounds: number) => ({
  number, text: 'Uji', options: ['a', 'b'], correct: 0, multiplier: 1, secret: false, rounds: Array.from({ length: rounds }, () => ({ counts: [1, 0], answered: 1, percent: 100 })),
});
const report = (over: Partial<Report> = {}): Report => ({
  id: 1, title: 'Uji', opened_at: '2026-12-27T03:00:00Z', changed: [], id_label: 'NIM', grade_round: 'last', warmup: true, total: 3, letters: true, incomplete: false,
  questions: [question(1, 2), question(3, 1)], players: [player('Budi', '10'), player('Ani', '007')], ...over,
});

/** Reads a CSV file as a spreadsheet does before it looks at the values. */
function parse(csv: string) {
  assert.equal(csv[0], '\ufeff');
  const rows: string[][] = [[]];
  for (const [, raw, end] of csv.slice(1).matchAll(/("(?:[^"]|"")*"|[^";\r\n]*)(;|\r\n)/g)) {
    rows.at(-1)!.push(raw.startsWith('"') ? raw.slice(1, -1).replaceAll('""', '"') : raw);
    if (end === '\r\n') rows.push([]);
  }
  return rows.slice(0, -1);
}
/** What a cell shows: a fixed text, or the text itself when a spreadsheet leaves it alone. */
const shown = (value: string) => {
  const fixed = /^="((?:[^"]|"")*)"$/.exec(value);
  if (fixed) return fixed[1].replaceAll('""', '"');
  assert.match(value, /^(\p{L}\P{Nd}*)?$/u, `a spreadsheet would change or run ${value}`);
  assert.doesNotMatch(value, /^(true|false|benar|salah)$/i, 'a spreadsheet makes this a logical value');
  return value;
};

test('the table has the number correct, the points, and each round apart', () => {
  assert.equal(
    toCsv(report()),
    '\ufeff"Nama";"NIM";"Jumlah benar";"Jumlah soal";"Tidak menjawab";"Poin permainan";"Soal 1 (pertama)";"Soal 1 (jawab ulang)";"Soal 3"\r\n' +
      '"Ani";"=""007""";1;2;1;-400;"=""Salah""";"=""Benar""";"Tidak menjawab"\r\n' +
      '"Budi";"=""10""";1;2;1;-400;"=""Salah""";"=""Benar""";"Tidak menjawab"\r\n',
  );
});

test('without an ID number there is no column for it, also when a server sends one', () => {
  const rows = parse(toCsv(report({ id_label: undefined })));
  assert.deepEqual(rows[0].slice(0, 3), ['Nama', 'Jumlah benar', 'Jumlah soal']);
  assert.ok(!rows.flat().some((v) => v.includes('007')));
});

test('ID numbers stay as they were typed', () => {
  for (const id of ['00123', '12345678901234567890', '1E5', '1-2', '3/4', '12,5', '1.000', '٠٠١٢', 'A-007', 'MAR12', '-5', 'ＡＢ', 'TI 2026/01', 'TRUE', 'false', 'Trueman', 'Benar', 'SALAH']) assert.equal(shown(parse(`\ufeff${cell(id)}\r\n`)[0][0]), id);
});

test('nothing that a player typed can run or leave its cell', () => {
  const nasty = [
    '=1+1', '+62812', '-2+3', '@SUM(A1)', "=cmd|' /C calc'!A0", '="x"&A1', '"&A1&"', '=HYPERLINK("http://x";1)', '＝1+1', "'=1", ' =1', 'a;b;=1', 'a","=1', 'a"";=1', 'Siti "Ti" N.',
    'a\r\n=1+1', 'a\n;=1', '\t=1', '\u2028=1', '|', '%', '😀=1',
  ];
  for (const name of nasty) {
    const rows = parse(toCsv(report({ id_label: name, players: [player(name, name)] })));
    assert.deepEqual(rows.map((r) => r.length), [9, 9], name);
    const clean = name.replace(/[\r\n\t\u2028]+/g, ' ').trim();
    assert.deepEqual([rows[0][1], rows[1][0], rows[1][1]].map(shown), [clean, clean, clean]);
  }
});

test('the longest texts that the server accepts fit in a formula of Excel', () => {
  // server/internal/game/hub.go and join.student_id_label. Excel refuses a fixed text of more than 255 characters.
  for (const text of ['"'.repeat(40), '😀'.repeat(40)]) assert.ok(cell(text).length < 255, `${cell(text).length}`);
});

test('everybody has a row, also with the same ID number or none', () => {
  const players = [player('Dodi'), player('Budi', '10'), player('Ani', '9'), player('Cici', '9'), player('citra', '')];
  assert.deepEqual(inOrder({ id_label: 'NIM', players }).map((p) => p.name), ['Ani', 'Cici', 'Budi', 'citra', 'Dodi']);
  assert.deepEqual(inOrder({ players }).map((p) => p.name), ['Ani', 'Budi', 'Cici', 'citra', 'Dodi']);
});

test('the file name fits every system', () => {
  assert.equal(fileName({ title: 'Kuis 1/2: "akar"?\n', opened_at: '2026-12-27T12:00:00' }), 'Laporan Kuis 1 2 akar 2026-12-27.csv');
  assert.equal(fileName({ title: '???', opened_at: '2026-01-02T12:00:00' }), 'Laporan 2026-01-02.csv');
});

test('the file name fits in 255 bytes and never ends in half a character', () => {
  const opened_at = '2026-01-02T12:00:00';
  for (const [title, kept] of [['😀'.repeat(80), '😀'.repeat(50)], [`a${'😀'.repeat(80)}`, `a${'😀'.repeat(49)}`], ['語'.repeat(80), '語'.repeat(60)], ['x'.repeat(80), 'x'.repeat(60)]]) {
    const name = fileName({ title, opened_at });
    assert.equal(name, `Laporan ${kept} 2026-01-02.csv`);
    assert.ok(new TextEncoder().encode(name).length <= 230 && name.isWellFormed());
  }
});
