// Pure rules for the questions of an AI that the teacher is looking at: which can be added, and formulas that lost their backslash.
import { parse } from '../../rich/parse.ts';
import { isCommand } from './latex.ts';
import type { Found, Lost } from './paste.ts';
import { type Entry, problems, type Question, type Rules } from './questions.ts';

export interface Item extends Found {
  /** The teacher wants it. */
  use: boolean;
  /** The question as it was read, to recognize it when it is read again. */
  origin: Question;
  /** What looks like a lost backslash is right after all. */
  fine?: boolean;
  /** The options of the other type, as in the editor. */
  other?: Entry['other'];
  /** The option that was marked correct has been removed. */
  lostCorrect?: boolean;
}

/** After a change in the form. Who marks another correct answer has seen it, so counting from 0 is no longer a doubt. */
export const edit = (item: Item, q: Question): Item => ({ ...item, q, guessed: false, ...(q.correct !== item.q.correct && { fromZero: false }) });

const LETTER: Record<string, string> = { '\b': 'b', '\f': 'f', '\n': 'n', '\r': 'r', '\t': 't' };
const SUSPECT = /[\b\f\n\r\t]([a-zA-Z]*)/g;
/** Stands beside each suspect, to see in which part of the text it is. No text has it. */
const FLAG = '\ue000';

/** In which kind of part each of these places is. put: what stands there meanwhile, with one FLAG. */
function kinds(text: string, places: number[], put: (mark: string) => string) {
  const plain = text.replaceAll(FLAG, ' ');
  let flagged = '';
  let from = 0;
  for (const at of places) {
    flagged += plain.slice(from, at) + put(plain[at]);
    from = at + 1;
  }
  return parse(flagged + plain.slice(from)).flatMap((p) =>
    Array<typeof p.kind>((p.kind === 'text' ? p.text : p.kind === 'math' ? p.source : p.code).split(FLAG).length - 1).fill(p.kind),
  );
}

/**
 * Where a text lost a backslash, never in code. No text means \b, \f, or a lone \r in front of a letter. A tab counts in front of the rest of a command,
 * and a new line only when that also makes it part of a formula, because "u = 3" and "i." can start a line too.
 */
function scars(text: string): { at: number; command: string }[] {
  const suspects = [...text.matchAll(SUSPECT)].flatMap(({ 0: found, 1: word, index }) => {
    const letter = LETTER[found[0]];
    const sure = letter === 'b' || letter === 'f' || (letter === 'r' && word !== '');
    return sure || isCommand(letter, text.slice(index + 1, index + 40)) ? [{ at: index, command: `\\${letter}${word}`, sure }] : [];
  });
  if (!suspects.length) return [];
  const now = kinds(text, suspects.map((s) => s.at), (mark) => mark + FLAG);
  const outside = suspects.filter((_, i) => now[i] !== 'code');
  // "$\neq$" is a formula only with its backslash, so the formulas are looked for in the repaired text.
  const then = kinds(text, outside.map((s) => s.at), (mark) => `${FLAG}\\${LETTER[mark]}`);
  return outside.filter(({ command, sure }, i) => sure || then[i] === 'math' || (command[1] === 't' && command !== '\\tt'));
}

const texts = (q: Question) => [q.text, ...q.options, q.explanation];

/** The commands that probably lost their backslash, each once. */
export const damage = (q: Question): string[] => [...new Set(texts(q).flatMap((text) => scars(text).map((s) => s.command)))];

export function repair(q: Question): Question {
  const mend = (text: string) => scars(text).reduceRight((all, { at }) => `${all.slice(0, at)}\\${LETTER[all[at]]}${all.slice(at + 1)}`, text);
  return { ...q, text: mend(q.text), options: q.options.map(mend), explanation: mend(q.explanation) };
}

export const issuesOf = (item: Item, rules: Rules) => problems({ key: item.number, q: item.q }, rules);
export const isDamaged = (item: Item) => !item.fine && damage(item.q).length > 0;
export const isReady = (item: Item, rules: Rules) => issuesOf(item, rules).length === 0 && !isDamaged(item) && !item.guessed;

/** What the button adds, what the teacher wants but still has to be fixed, and how many are too many. room: how many the quiz can still have. */
export function sort(items: Item[], rules: Rules, room: number) {
  const wanted = items.filter((item) => item.use);
  const ready = wanted.filter((item) => isReady(item, rules));
  return { ready, waiting: wanted.filter((item) => !ready.includes(item)), left: items.length - wanted.length, over: Math.max(0, ready.length - room) };
}

const same = (a: Question, b: Question) => JSON.stringify(a) === JSON.stringify(b);

/** What a question is recognized by: not by lost backslashes or spaces. */
function face(question: Question) {
  const q = repair(question);
  const plain = (text: string) => text.replace(/\s+/g, ' ').trim();
  return { type: q.type, text: plain(q.text), options: q.options.map(plain) };
}
type Face = ReturnType<typeof face>;

/** How much of the options is the same, from 0 to 1, or -1 for another question. Questions such as "Manakah yang benar?" differ only in their options. */
function likeness(a: Face, b: Face): number {
  if (!a.text || a.type !== b.type || a.text !== b.text) return -1;
  const most = Math.max(a.options.length, b.options.length);
  if (a.type === 'true_false' || most === 0) return 1;
  const left = [...b.options];
  const shared = a.options.filter((option) => left.includes(option) && left.splice(left.indexOf(option), 1)).length;
  return shared / most >= 0.5 ? shared / most : -1;
}

/**
 * The questions of the next answer, behind those that are there. Nothing that is there goes away, and what the teacher changed stays as it is.
 * A question that is there already, as it was read, is not repeated. Another version of it takes its place, unless the teacher changed it: kept counts those.
 */
export function join(items: Item[], read: { questions: Found[]; lost: Lost[] }, before: Lost[]) {
  const all = items.map((item): Item => ({ ...item }));
  const free = new Set(all);
  const met = new Map<Found, Item>();
  const meet = (one: Found, item: Item) => {
    free.delete(item);
    met.set(one, item);
  };
  for (const one of read.questions) {
    const item = [...free].find(({ origin }) => same(origin, one.q));
    if (!item) continue;
    meet(one, item);
    if (!one.guessed) item.guessed = undefined; // now it was read without guessing
    if (one.fromZero && item.q.correct === item.origin.correct) item.fromZero = true;
  }
  const old = [...free].map((item) => ({ item, face: face(item.origin) }));
  const pairs = read.questions
    .filter((one) => !met.has(one))
    .flatMap((one) => {
      const own = face(one.q);
      return old.map(({ item, face }) => ({ one, item, alike: likeness(face, own) }));
    })
    .filter(({ alike }) => alike >= 0)
    .sort((a, b) => b.alike - a.alike);
  let replaced = 0;
  let kept = 0;
  for (const { one, item } of pairs) {
    if (met.has(one) || !free.has(item)) continue;
    meet(one, item);
    if (same(item.q, item.origin) || same(item.q, repair(item.origin))) {
      // The same number may still be one too low: only another one shows that it was counted again.
      const doubt = item.fromZero && item.origin.correct === one.q.correct;
      Object.assign(item, { cut: undefined, guessed: undefined, fine: undefined, other: undefined, lostCorrect: undefined, fromZero: undefined }, one, { number: item.number, origin: one.q }, doubt && { fromZero: true });
      replaced++;
    } else if (!same(item.q, one.q)) kept++;
  }

  let number = Math.max(0, ...items.map((item) => item.number), before.at(-1)?.number ?? 0);
  const known = new Map(before.map((one) => [one.source, one.number]));
  const lost: Lost[] = [];
  let next = 0;
  const loseUntil = (end: number) => {
    for (; next < read.lost.length && read.lost[next].number < end; next++) {
      const { source } = read.lost[next];
      lost.push({ source, number: known.get(source) ?? ++number });
      known.delete(source);
    }
  };
  for (const one of read.questions) {
    loseUntil(one.number);
    if (!met.has(one)) all.push({ ...one, number: ++number, use: true, origin: one.q });
  }
  loseUntil(Infinity);
  lost.sort((a, b) => a.number - b.number);
  return { items: all, lost, known: met.size - replaced - kept, replaced, kept };
}
