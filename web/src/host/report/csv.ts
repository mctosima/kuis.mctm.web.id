import { id, numbered } from '../../strings.ts';
import type { PlayerReport, Report } from '../../types.ts';

const t = id.report.csv;

const alphabet = new Intl.Collator('id-ID', { numeric: true });

/** By ID number when the game asked for one, as in most class lists, with those who left it empty last. Otherwise by name. */
export const inOrder = ({ id_label, players }: Pick<Report, 'id_label' | 'players'>): PlayerReport[] =>
  [...players].sort(
    (a, b) =>
      (id_label ? Number(!a.student_id) - Number(!b.student_id) || alphabet.compare(a.student_id ?? '', b.student_id ?? '') : 0) || alphabet.compare(a.name, b.name),
  );

const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

/**
 * A text that somebody typed, for a spreadsheet. Opening a CSV file turns 00123 into 123, 12345678901234567890 into 1.23E+19, 1-2 into a date, and
 * runs whatever starts with = + - or @. Only words without digits are safe as they are, except true and false, which with Indonesian settings are also
 * benar and salah. Everything else becomes a formula that is one fixed text, ="00123", in which nothing runs. A mark in front, such as ' or a tab, would stay in the cell and break looking the number up in a class
 * list. Excel allows 255 characters in such a text; the server allows 40 for a number and for what the host calls it, and 20 for a name.
 */
export function cell(text: string) {
  const line = text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim();
  return line === '' || /^(?!(?:true|false|benar|salah)$)\p{L}\P{Nd}*$/iu.test(line) ? quote(line) : quote(`=${quote(line)}`);
}

/**
 * The results of each player. Semicolons, because Excel splits at the list separator of the computer, and with Indonesian settings the comma is for
 * decimals. The mark at the start tells Excel that it is UTF-8. A line "sep=;" would switch that off, and is a row of its own in Google Sheets.
 */
export function toCsv(report: Report) {
  const { id_label, questions } = report;
  const rows = [
    [
      t.name, ...(id_label ? [id_label] : []), t.correct, t.of, t.blank, t.points,
    ].map((title, i) => (id_label && i === 1 ? cell(title) : quote(title))).concat(
      questions.flatMap((q) => (q.rounds.length > 1 ? q.rounds.map((_, round) => quote(t.round(q.number, round))) : [quote(numbered(q.number))])),
    ),
    ...inOrder(report).map((p) => [
      cell(p.name), ...(id_label ? [cell(p.student_id ?? '')] : []), p.correct, questions.length, p.blank, p.points,
      ...p.marks.flatMap((marks) => [...marks].map((mark) => cell(t.marks[mark] ?? ''))),
    ]),
  ];
  return `\ufeff${rows.map((row) => `${row.join(';')}\r\n`).join('')}`;
}

/** As much of the start as fits, never half a character. */
function shorten(text: string, bytes: number) {
  const encoder = new TextEncoder();
  let short = '';
  for (const character of text) {
    if ((bytes -= encoder.encode(character).length) < 0) break;
    short += character;
  }
  return short;
}

/**
 * A name that Windows, Mac, and phones accept. Many systems allow 255 bytes, and an emoji takes 4 or more. The words around the title take 23,
 * and the browser needs some for " (1)" or for the name while it downloads.
 */
export function fileName({ title, opened_at }: Pick<Report, 'title' | 'opened_at'>) {
  const day = new Date(opened_at);
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  const words = title.replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const safe = shorten([...words].slice(0, 60).join(''), 200).trim();
  return `${t.file} ${safe} ${date}.csv`.replace(/ +/g, ' ');
}
