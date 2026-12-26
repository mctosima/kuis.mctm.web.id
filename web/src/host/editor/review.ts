// Pure rules for the questions of an AI that the teacher is looking at: which can be added, and formulas that lost their backslash.
import { parse } from '../../rich/parse.ts';
import type { Found } from './paste.ts';
import { type Entry, problems, type Question, type Rules } from './questions.ts';

export interface Item extends Found {
  /** The teacher wants it. */
  use: boolean;
  /** What looks like a lost backslash is right after all. */
  fine?: boolean;
  /** The options of the other type, as in the editor. */
  other?: Entry['other'];
  /** The option that was marked correct has been removed. */
  lostCorrect?: boolean;
}

/** The commands of LaTeX that start with \n, \r, or \t, without that letter. In JSON those are a new line, a return, and a tab, so "\theta" becomes a tab and "heta". */
const AFTER: Record<string, Set<string>> = Object.fromEntries(
  Object.entries({
    '\n': 'abla atural e earrow eg eq eqq exists geq gtr i leq less mid ot otin parallel prec rightarrow leftarrow sim subseteq succ supseteq u warrow',
    '\r': 'angle brace brack ceil floor ho ight ightarrow ightharpoonup ightharpoondown ightleftharpoons m vert Vert',
    '\t': 'ag an anh au binom ext extbf extit extrm extsf exttt extstyle frac herefore heta hickapprox hicksim ilde imes o op riangle riangledown riangleleft riangleright',
  }).map(([mark, words]) => [mark, new Set(words.split(' '))]),
);
const LETTER: Record<string, string> = { '\b': 'b', '\f': 'f', '\n': 'n', '\r': 'r', '\t': 't' };
const SUSPECT = /[\b\f\n\r\t](?:[a-zA-Z]+)?/g;
/** Stands behind each suspect, to see in which part of the text it is. No text has it. */
const FLAG = '\ue000';

/**
 * Where a text lost a backslash. A new line or a tab can also be meant, so those count only in front of the rest of a command, and never in code.
 * A new line counts only in a text with a dollar sign, because lists have lines such as "i." too. No text means the other two characters.
 */
function scars(text: string): { at: number; command: string }[] {
  const suspects = [...text.matchAll(SUSPECT)].filter(([found]) => !(found[0] in AFTER) || AFTER[found[0]].has(found.slice(1)));
  if (!suspects.length) return [];
  let flagged = '';
  let from = 0;
  for (const { index } of suspects) {
    flagged += text.slice(from, index + 1).replaceAll(FLAG, ' ') + FLAG;
    from = index + 1;
  }
  const parts = parse(flagged + text.slice(from).replaceAll(FLAG, ' '));
  const math = parts.some((p) => p.kind === 'math' || (p.kind === 'text' && p.text.includes('$')));
  const inCode = parts.flatMap((p) => Array<boolean>((p.kind === 'text' ? p.text : p.kind === 'math' ? p.source : p.code).split(FLAG).length - 1).fill(p.kind === 'code'));
  return suspects.flatMap(({ 0: found, index }, i) => {
    const mark = found[0];
    const sure = mark === '\b' || mark === '\f';
    return sure || (!inCode[i] && (mark !== '\n' || math)) ? [{ at: index, command: `\\${LETTER[mark]}${found.slice(1)}` }] : [];
  });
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
export const isReady = (item: Item, rules: Rules) => issuesOf(item, rules).length === 0 && !isDamaged(item);

/** What the button adds, what the teacher wants but still has to be fixed, and how many are too many. room: how many the quiz can still have. */
export function sort(items: Item[], rules: Rules, room: number) {
  const wanted = items.filter((item) => item.use);
  const ready = wanted.filter((item) => isReady(item, rules));
  return { ready, waiting: wanted.filter((item) => !ready.includes(item)), left: items.length - wanted.length, over: Math.max(0, ready.length - room) };
}
