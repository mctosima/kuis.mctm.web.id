// Math and code in the text of questions, options, and explanations: docs/03-quizzes-and-questions.md#math-and-code.
// Pure, so the editor, the screens of a game, and later the import of pasted questions all read a text the same way.
// The server has the same rules, to shorten a text without cutting a formula: change server/internal/game/rich.go too, and add a case to cases.json.

import { isLanguage } from './languages.ts';

export type Part =
  | { kind: 'text'; text: string }
  /** source: exactly what the teacher wrote, shown when the formula cannot be. */
  | { kind: 'math'; tex: string; display: boolean; source: string }
  | { kind: 'code'; code: string; block: false }
  /** lang: as written, in lower case; empty when none was. */
  | { kind: 'code'; code: string; block: true; lang: string };

/** Fences first: ```lang, a line break, and the code up to the next fence that is at least as long. */
const FENCE = /(`{3,})([^`\n]*)\n([\s\S]*?)\1`*/y;
const TICKS = /`+/y;
const MATH_WORD = String.raw`(?:(?:arc)?(?:sin|cos|tan|sec|csc|cot)h?|log|ln|exp|lim|mod|max|min|gcd|det)(?!\p{L})`;
/** After an amount and its dollar sign, another amount, a currency, or "-an": "10$-20$", "10$=Rp150.000, 20$=…", "10$-an". Not "2$-x$" or "1$+1 = 2$". */
const AFTER_MONEY = new RegExp(
  String.raw`^(?:[-+=−]\s?\d[\d.,]*(?:\$|[,;]\s|\s+(?!${MATH_WORD})\p{L}{2,})|=\s?(?!${MATH_WORD})\p{L}{2,3}\$?\.?\s?\d|-an(?![\p{L}$]))`,
  'u',
);
/** A dollar sign alone between brackets or quotes: "USD ($) dan AUD (A$)". */
const ALONE = /^(?:\(\$\)|\[\$\]|"\$"|“\$”|'\$'|‘\$’)(?!\$)/;
/** An amount, with what may touch it: "5", "5k", "5rb", "5/kg", "5/m²", "5-an", "5)". One letter after the slash is a unit only when it is a usual one, so not in "5/x". */
const AMOUNT = /^\d[\d.,]*((?:rb|jt|ribu|juta|([kKM]))?(?:\/(?:\p{L}{2,}|([mglsh]))[²³]?)*(?:-an)?[)\],;?"'”’]*)(?=\s)/u;
const STARTS_WITH_MATH_WORD = new RegExp(String.raw`^\s+${MATH_WORD}`, 'u');
/** At least two words or numbers, and no sign that only a formula has. */
const SENTENCE = /^(?:\s+[^\s\\^_={}+*<>]+){2,}\s*$/;
const NORMAL_WORD = new RegExp(String.raw`\s(?!${MATH_WORD})\p{L}{2,}`, 'u');
const BRACKET_WORD = new RegExp(String.raw`\s\((?!${MATH_WORD})\p{L}{2,}`, 'u');

/**
 * What stands between two dollar signs is a sentence about money: an amount followed by words, such as "$5 atau 10$", "$5 juta dan A$", "$5/kg atau 10$".
 * Not "$5 cm$", "$5 x 3$", "$2 sin x$", "$5k + 2$", or "$5, 6, 7$".
 */
function isMoney(tex: string): boolean {
  if (/^\d[^\\]*\($/.test(tex)) return true; // "($5), ($x)": no formula ends with an opening bracket
  const amount = AMOUNT.exec(tex);
  if (!amount) return false;
  const [all, touching, suffix, unit] = amount;
  const rest = tex.slice(all.length);
  if (STARTS_WITH_MATH_WORD.test(rest) || (touching && !/^\s+\p{L}{2,}/u.test(rest))) return false;
  // "$3k untuk semua k$": the letter is a variable.
  const letter = unit ?? suffix;
  if (letter && new RegExp(String.raw`\p{L}\s+${letter}(?!\p{L})`, 'u').test(rest)) return false;
  if (!SENTENCE.test(rest)) return false;
  // "$100 (atau 90$)": the bracket closes behind the dollar sign, which no formula does.
  return NORMAL_WORD.test(rest) || (rest.split('(').length > rest.split(')').length && BRACKET_WORD.test(rest));
}

function codeAt(text: string, at: number): { part: Part; end: number } | null {
  FENCE.lastIndex = at;
  const fence = FENCE.exec(text);
  if (fence?.[3].trim()) {
    const first = fence[2].trimEnd();
    const word = first.trim().toLowerCase();
    // Anything else there is code that starts on that line, such as "```else" or "```int x = 5;".
    const lang = isLanguage(word) ? word : '';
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
  // The amount can also stand before the dollar sign: "10$, 20$", "(10$)", "10$/kg", "10$? Atau 5$". Not "5$!$".
  if (!display && /\d/.test(text[at - 1] ?? '')) {
    const next = text.slice(from, from + 40);
    if (/^(?:[,.;)\]/"'”’–]|[?!:]\s)/.test(next) || AFTER_MONEY.test(next)) return null;
  }
  if (!display && at > 0 && ALONE.test(text.slice(at - 1, from + 2))) return null;
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '`') {
      if (codeAt(text, i)) return null; // dollars inside code are code
      while (text[i + 1] === '`') i++; // the whole run is text, not a shorter mark in it
    } else if (!display && text[i] === '\n' && /^\n[ \t]*\n/.test(text.slice(i))) return null;
    else if (text[i] === '$') {
      if (display && text[i + 1] !== '$') continue;
      const tex = text.slice(from, i);
      if (!tex.trim()) return null;
      if (!display && (/\s$/.test(tex) || /\d/.test(text[i + 1] ?? '') || isMoney(tex))) return null;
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
