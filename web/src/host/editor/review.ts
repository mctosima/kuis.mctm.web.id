// Pure rules for the questions of an AI that the teacher is looking at: which can be added, and formulas that lost their backslash.
import { parse } from '../../rich/parse.ts';
import { isCommand } from './latex.ts';
import type { Found, Lost } from './paste.ts';
import { type Entry, problems, type Question, type Rules } from './questions.ts';

export interface Item extends Found {
  /** The teacher wants it. */
  use: boolean;
  /** The question as it was read, to recognize it when it is read again. */
  origin?: string;
  /** It is in the text that was read last. */
  last?: boolean;
  /** What looks like a lost backslash is right after all. */
  fine?: boolean;
  /** The options of the other type, as in the editor. */
  other?: Entry['other'];
  /** The option that was marked correct has been removed. */
  lostCorrect?: boolean;
}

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

/** Whether this is the text that was read before, corrected or with more behind it: at least half of the old one still stands at its start and end. */
export function isSameText(old: string, text: string): boolean {
  const most = Math.min(old.length, text.length);
  let start = 0;
  while (start < most && old[start] === text[start]) start++;
  let end = 0;
  while (end < most - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  return old.length > 0 && start + end >= old.length / 2;
}

/** How much of a question is the same. "Benar" and "Salah" are in every question of that type, so they say nothing. */
const likeness = (a: Question, b: Question) =>
  [
    a.text.trim() !== '' && a.text === b.text,
    a.type !== 'true_false' && a.options.length > 0 && JSON.stringify(a.options) === JSON.stringify(b.options),
    a.explanation.trim() !== '' && a.explanation === b.explanation,
  ].filter(Boolean).length;

/**
 * The questions of the next answer, behind those that are there. Nothing that is there goes away, and what the teacher changed stays as it is.
 * A question that is there already is not repeated. again: the text is a corrected one, so a question that differs only partly takes the place of its old version.
 */
export function join(items: Item[], read: { questions: Found[]; lost: Lost[] }, before: Lost[], again: boolean) {
  const all = items.map((item): Item => ({ ...item, last: again && item.last }));
  const free = new Set(all);
  const met = new Map<Found, Item>();
  const meet = (one: Found, item: Item | undefined) => {
    if (!item) return;
    free.delete(item);
    met.set(one, item);
    item.last = true;
  };
  for (const one of read.questions) {
    const origin = JSON.stringify(one.q);
    meet(one, [...free].find((item) => item.origin === origin));
  }
  let replaced = 0;
  for (const one of again ? read.questions : []) {
    if (met.has(one)) continue;
    let best: Item | undefined;
    let most = 0;
    for (const item of free) {
      const alike = item.last && item.origin ? likeness(JSON.parse(item.origin), one.q) : 0;
      if (alike > most) [best, most] = [item, alike];
    }
    meet(one, best);
    if (!best || JSON.stringify(best.q) !== best.origin) continue;
    Object.assign(best, { cut: undefined, guessed: undefined, fine: undefined, other: undefined, lostCorrect: undefined }, one, { number: best.number, origin: JSON.stringify(one.q) });
    replaced++;
  }

  let number = Math.max(0, ...items.map((item) => item.number), before.at(-1)?.number ?? 0);
  const known = new Map(again ? before.map((one) => [one.source, one.number]) : []);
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
    if (!met.has(one)) all.push({ ...one, number: ++number, use: true, origin: JSON.stringify(one.q), last: true });
  }
  loseUntil(Infinity);
  lost.sort((a, b) => a.number - b.number);
  return { items: all, lost, known: met.size - replaced, replaced };
}
