// Math and code in the text of questions, options, and explanations: docs/03-quizzes-and-questions.md#math-and-code.
// Pure, so the editor, the screens of a game, and later the import of pasted questions all read a text the same way.

import { language } from './languages.ts';

export type Part =
  | { kind: 'text'; text: string }
  /** source: exactly what the teacher wrote, shown when the formula cannot be. */
  | { kind: 'math'; tex: string; display: boolean; source: string }
  | { kind: 'code'; code: string; block: false }
  /** lang: as written, in lower case; empty when none was. */
  | { kind: 'code'; code: string; block: true; lang: string };

/** Fences first: ```lang, a line break, and the code up to the next fence that is at least as long. */
const FENCE = /(`{3,})([^`\n]*)\n([\s\S]*?)\1`*/y;
/** Only one word can be a language. Anything else behind the opening fence is code that starts there, such as "```int x = 5;" or "```c = 5". */
const LANG = /^[a-z][\w.#-]*$/i;
const TICKS = /`+/y;
/**
 * "$5 atau 10$", "$5 juta dan A$": an amount followed by words is a sentence about money. "$5 cm$" and "$5 x 3$" are not.
 * A unit or a mark may touch the amount when a word comes next: "$5/kg atau 10$", "($5) atau (10$)". So "$5x + 2$" and "$5, 6, 7$" stay math.
 * An amount up to an opening bracket is no formula either: "($5), ($x)".
 */
const MONEY =
  /^\d[\d.,]*(?:(?=\s)|(?:(?:\/\p{L}+[²³]?)+|rb|jt|ribu|juta)?[)\],;:?"'”’]*(?=\s+\p{L}{2,}))(?=(?:\s+[^\s\\^_={}+*<>]+){2,}\s*$).*\s\p{L}{2,}|^\d[^\\]*\($/su;

function codeAt(text: string, at: number): { part: Part; end: number } | null {
  FENCE.lastIndex = at;
  const fence = FENCE.exec(text);
  if (fence?.[3].trim()) {
    const first = fence[2].trimEnd();
    const word = first.trim().toLowerCase();
    const lang = LANG.test(word) || language(word) ? word : '';
    const code = fence[3].replace(/\n[ \t]*$/, '');
    return { part: { kind: 'code', code: first && !lang ? `${first}\n${code}` : code, block: true, lang }, end: FENCE.lastIndex };
  }
  TICKS.lastIndex = at;
  const open = TICKS.exec(text)?.[0].length ?? 0;
  for (let i = at + open; open > 0 && (i = text.indexOf('`', i)) >= 0; ) {
    TICKS.lastIndex = i;
    const run = TICKS.exec(text)![0].length;
    if (run === open) {
      const inside = text.slice(at + open, i).replace(/\n/g, ' ');
      if (!inside.trim()) return null;
      // As in Markdown: one space on both sides lets the code itself start or end with a backtick.
      return { part: { kind: 'code', code: inside.replace(/^ (.*) $/s, '$1'), block: false }, end: i + open };
    }
    i += run;
  }
  return null;
}

function mathAt(text: string, at: number): { part: Part; end: number } | null {
  const display = text.startsWith('$$', at);
  const from = at + (display ? 2 : 1);
  // "US$5" is money.
  if (!display && (/\s/.test(text[from] ?? ' ') || /\p{L}/u.test(text[at - 1] ?? ''))) return null;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '`' && codeAt(text, i)) return null; // dollars inside code are code
    else if (!display && text[i] === '\n' && /^\n[ \t]*\n/.test(text.slice(i))) return null;
    else if (text[i] === '$') {
      if (display && text[i + 1] !== '$') continue;
      const tex = text.slice(from, i);
      if (!tex.trim()) return null;
      if (!display && (/\s$/.test(tex) || /\d/.test(text[i + 1] ?? '') || MONEY.test(tex))) return null;
      const end = i + (display ? 2 : 1);
      return { part: { kind: 'math', tex: tex.trim(), display, source: text.slice(at, end) }, end };
    }
  }
  return null;
}

/** Anything that is not clearly math or code stays the text that it is. */
export function parse(text: string): Part[] {
  const parts: Part[] = [];
  let plain = '';
  const flush = () => {
    if (plain) parts.push({ kind: 'text', text: plain });
    plain = '';
  };
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (c === '\\' && text[i + 1] === '$') {
      plain += '$';
      i += 2;
      continue;
    }
    const found = c === '`' ? codeAt(text, i) : c === '$' ? mathAt(text, i) : null;
    if (found) {
      flush();
      parts.push(found.part);
      i = found.end;
      continue;
    }
    // An opening mark without its end is text as a whole, or its second half would be tried again.
    const mark = c === '`' ? /^`+/.exec(text.slice(i))![0] : text.startsWith('$$', i) ? '$$' : c;
    plain += mark;
    i += mark.length;
  }
  flush();
  return parts;
}

export const hasMath = (parts: Part[]) => parts.some((p) => p.kind === 'math');

/** About how many characters wide it is on the screen. Commands such as \frac are written long and shown short. */
export function width(parts: Part[]): number {
  const one = (p: Part) => {
    if (p.kind === 'text') return p.text.length;
    if (p.kind === 'math') return p.tex.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}^_\\\s]/g, '').length;
    return p.block ? 0 : p.code.length;
  };
  return parts.reduce((sum, p) => sum + one(p), 0);
}

/** The formulas that cannot be shown, as they were written. render gives null for those: `render` in math.ts. */
export const brokenMath = (text: string, render: (tex: string, display: boolean) => string | null): string[] =>
  parse(text).flatMap((p) => (p.kind === 'math' && render(p.tex, p.display) === null ? [p.source] : []));
