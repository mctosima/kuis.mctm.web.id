// Reads the questions out of what an AI answered: docs/03-quizzes-and-questions.md#paste-from-ai. Pure, and nothing in the text is trusted.
// Not JSON.parse: that says only that something is wrong, and one bad question would cost all others.
import { id } from '../../strings.ts';
import { isCommand, isWhole } from './latex.ts';
import { offered, type Question, type Rules } from './questions.ts';

const examples = Object.values(id.editor.paste.examples).map((text): Fields => new Map(Object.entries(JSON.parse(text))));

export interface Found {
  /** Its place in the answer of the AI, 1 being the first. */
  number: number;
  q: Question;
  /** It was so absurdly long that only the start was taken. It is still over the limits, so it cannot be added like this. */
  cut?: boolean;
  /** Quotes in it were not escaped, so where its texts end is a guess. An option can be split in two, and the correct one shifted. */
  guessed?: boolean;
  /** A question of its answer has 0 as the correct one, so the AI may have counted from 0 in all of them. Not part of the question itself. */
  fromZero?: boolean;
}

export type Lost = { number: number; source: string };
export type Answer =
  | { ok: false; reason: 'empty' | 'too_long' | 'no_json' | 'no_questions' | 'unreadable' | 'cut_off' | 'prompt' }
  | {
      ok: true;
      questions: Found[];
      /** Those that cannot be read, with how they start. */
      lost: Lost[];
      /** The answer stops in the middle of a question or of the list. */
      cutOff: boolean;
      /** How many come after the most that a quiz can have. */
      more: number;
      /** How many examples of the prompt were left out, because the prompt was pasted too. */
      examples?: number;
    };

/** Characters. Twice a full quiz, because of the marks of JSON and its indents. */
export function longestAnswer({ limits, types }: Rules): number {
  return 2 * limits.questions * (limits.text + limits.explanation + mostOptions(types) * limits.option);
}
const mostOptions = (types: Rules['types']) => Math.max(...Object.values(types).map((size) => size.max), 0);

/** Thrown where the text ends too early, and where something else stands than JSON has there. Not errors: a trace for each open bracket takes seconds. */
class Cut {}
class Wrong {}

/** A real answer is nested three deep. */
const DEEPEST = 12;
const SPACE = /\s*/y;
const PLAIN = /(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.])/y;
/** What can stand behind the closing quote of a value. In valid JSON it always does; other quotes were not escaped, and belong to the text. */
const AFTER_VALUE = /\s*(?:$|[}\]]|,\s*(?:$|["{[}\]\-\d]|true|false|null))/y;
/** Behind a quote inside a value: a quote or bracket before it is missing, and this already is the next field. */
const FIELD = /(?:type|text|options|correct|explanation)"\s*:/y;
/** Where the question after a broken one can start: at an object with this first field, or behind the end of another. Not the "}{" of \frac{1}{2}. */
const START = /\{\s*"([^"\\\n]{1,60})"\s*:|\}\s*(?:,\s*)?(?=\{\s*")/g;
const KNOWN = ['type', 'text', 'options', 'correct', 'explanation', 'questions'];
/** An answer in several parts: the next one starts inside the list of one that was cut off. */
const PART = /\{\s*"questions"\s*:/y;
/** The end of the list. */
const CLOSED = /\][^\S\n]*(?:$|[\n}`;])/g;
const QUOTE = /\s*"/y;

const ESCAPES: Record<string, string> = { '"': '"', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const ESCAPE = /\\(u[0-9a-fA-F]{4}|[^])/g;
const ESCAPE_OR_DOLLAR = /\$\$?|\\(u[0-9a-fA-F]{4}|[^])/g;

/**
 * The text between two quotes. An escape that JSON does not have, such as \s in \sin, is a backslash that was not doubled, so it stays one.
 * In a text with an undoubled command and without any doubled one, nothing was doubled, so "\\" is the line break of LaTeX and not half of it.
 * "\\x" can be a doubled command or a line break in front of x. Next to a command that is surely undoubled it is only the first when that command exists.
 * \n, \r, and \t mean a command only between dollar signs, and only in front of the rest of one.
 */
export function unescape(raw: string): string {
  if (!raw.includes('\\')) return raw;
  let single = false;
  /** Valid JSON never has it. */
  let sure = false;
  let doubled = false;
  let known = false;
  let math = false;
  for (const { 1: c, index } of raw.matchAll(ESCAPE_OR_DOLLAR)) {
    if (c === undefined) math = !math;
    else if (c === '\\') {
      const next = raw.slice(index + 2, index + 40);
      const four = next.startsWith('\\\\');
      doubled ||= four || /^[a-zA-Z]/.test(next);
      known ||= four || isWhole(next);
    } else if (c.length === 1 && /[a-zA-Z]/.test(c)) {
      const command = isCommand(c, raw.slice(index + 2, index + 40));
      sure ||= !(c in ESCAPES) || ((c === 'b' || c === 'f') && command);
      single ||= sure || (math && command);
    }
  }
  const keep = single && !(sure ? known : doubled);
  return raw.replace(ESCAPE, (found, c: string) =>
    c === '\\' ? (keep ? found : '\\') : c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : (ESCAPES[c] ?? found),
  );
}

/** Brackets that are not closed or not opened in this text, in order. */
function loose(text: string): string {
  const left: string[] = [];
  for (const [c] of text.matchAll(/[()[\]{}]/g)) {
    if (['()', '[]', '{}'].includes(left.at(-1) + c)) left.pop();
    else left.push(c);
  }
  return left.join('');
}

/**
 * Whether two values of a list are probably one text with an unescaped "," in it: s.split(",") looks like the end of a value and the start of the next one.
 * gaps: the spaces in front of each value, also around the comma. Valid JSON has the same ones in the whole list, or breaks its lines.
 */
function isSplit(list: unknown[], gaps: string[]): boolean {
  const between = gaps.slice(1);
  if (between.includes('') && between.some((gap) => gap !== '' && (!gap.includes('\n') || gaps[0].includes('\n')))) return true;
  return list.some((right, i) => {
    const left = list[i - 1];
    if (typeof left !== 'string' || typeof right !== 'string') return false;
    if (/\S\s+$/.test(left.slice(-9)) && /^(?:\s+\S|,)/.test(right)) return true;
    // Not ":(" beside ":)", and not the intervals "[0, 1[" and "]0, 1]".
    if (!/^[^()[\]{}]*[\p{L}\p{N}_]/u.test(left) || /^[\p{L}\p{N}_:;=([{]/u.test(right)) return false;
    return ['()', '[]', '{}'].includes((loose(left).at(-1) ?? '') + (loose(right)[0] ?? ''));
  });
}

type Fields = Map<string, unknown>;
const like = (fields: Fields) => fields.has('text') || fields.has('options');

class Reader {
  text: string;
  at = 0;
  found: { number: number; fields: Fields; guessed: boolean }[] = [];
  lost: Lost[] = [];
  cutOff = false;
  /** A list stopped without its end, and no question came after it. */
  unclosed = false;
  /** A quote in the current question was not escaped, or probably not. */
  guessing = false;
  count = 0;
  /** Characters that may still be read, some of them many times. A text of only brackets must not take forever. */
  budget: number;

  constructor(text: string) {
    this.text = text;
    this.budget = 20 * text.length + 1000;
  }

  /** The next character that is not a space. */
  peek(): string {
    SPACE.lastIndex = this.at;
    SPACE.exec(this.text);
    this.at = SPACE.lastIndex;
    if (this.at >= this.text.length) throw new Cut();
    return this.text[this.at];
  }

  value(depth = 0): unknown {
    if (depth > DEEPEST) throw new Wrong();
    const c = this.peek();
    if (c === '"') return this.string();
    if (c === '{') return this.object(depth);
    if (c === '[') {
      const list: unknown[] = [];
      const gaps: string[] = [];
      for (let from = ++this.at; this.peek() !== ']'; ) {
        gaps.push(this.text.slice(from, this.at).replace(',', ''));
        list.push(this.value(depth + 1));
        from = this.at;
        this.comma(']');
      }
      this.at++;
      this.guessing ||= isSplit(list, gaps);
      return list;
    }
    PLAIN.lastIndex = this.at;
    const plain = PLAIN.exec(this.text)?.[0];
    if (plain === undefined) throw this.text.length - this.at < 5 ? new Cut() : new Wrong();
    this.at += plain.length;
    // JSON has no 02, but it can only mean one number. It stays as it was written, because it can also be an option such as 007.
    return /^-?0\d/.test(plain) ? plain : JSON.parse(plain);
  }

  /** Between two values. One too many before the end is fine. */
  comma(end: string) {
    const c = this.peek();
    if (c === ',') this.at++;
    else if (c !== end) throw new Wrong();
  }

  /** fields: gets what was read, also when the rest is wrong. outer: may be the object around the list. */
  object(depth: number, fields: Fields = new Map(), outer?: () => void): Fields {
    this.at++;
    while (this.peek() !== '}') {
      if (this.text[this.at] !== '"') throw new Wrong();
      const key = this.string(true);
      // The same name twice: a quote is missing, and this already is the next question.
      if (this.peek() !== ':' || fields.has(key)) throw new Wrong();
      this.at++;
      if (outer && key === 'questions' && this.peek() === '[') {
        outer();
        this.list();
        if (this.cutOff) return fields;
      } else fields.set(key, this.value(depth + 1));
      this.comma('}');
    }
    this.at++;
    // A whole question inside another one, such as in its options: the outer one has no end.
    if (depth > 1 && fields.has('text') && fields.has('options')) throw new Wrong();
    return fields;
  }

  string(key = false): string {
    const { text } = this;
    const from = ++this.at;
    const field = () => {
      FIELD.lastIndex = this.at;
      return !key && FIELD.test(text);
    };
    if (field()) throw new Wrong();
    for (; this.at < text.length; this.at++) {
      const c = text[this.at];
      if (c === '\\') this.at++;
      else if (key && (c === '\n' || this.at - from > 100)) throw new Wrong();
      else if (c === '"') {
        AFTER_VALUE.lastIndex = this.at + 1;
        if (key || AFTER_VALUE.test(text)) return unescape(text.slice(from, this.at++));
        this.guessing = true;
        this.at++;
        if (field()) throw new Wrong();
        this.at--;
      }
    }
    this.at = text.length;
    throw new Cut();
  }

  /** Right behind the object. A quote there means that a quote and bracket inside a text looked like the end. */
  add(fields: Fields) {
    QUOTE.lastIndex = this.at;
    const guessed = this.guessing || QUOTE.test(this.text);
    this.found.push({ number: ++this.count, fields, guessed });
    this.unclosed = false;
    return guessed;
  }
  lose(from: number) {
    const source = this.text.slice(from, from + 120).replace(/\s+/g, ' ');
    this.lost.push({ number: ++this.count, source });
  }

  /** Goes to the next question after the broken one at `from`, which may have no end. False when there is none. */
  skip(from: number): boolean {
    const { text } = this;
    START.lastIndex = from;
    const first = START.exec(text);
    const own = first?.index === from ? first[1] : undefined; // all questions may start with a field such as "id"
    START.lastIndex = from + 1;
    for (let next; this.budget >= 0 && (next = START.exec(text)); ) {
      if (next[1] !== undefined && next[1] !== own && !KNOWN.includes(next[1])) continue;
      this.at = next[1] === undefined ? START.lastIndex : next.index;
      return true;
    }
    CLOSED.lastIndex = from;
    if (!CLOSED.test(text)) this.cutOff = true;
    this.at = text.length;
    return false;
  }

  /** A list of questions. One that cannot be read is skipped, and an answer that stops here keeps what came before. */
  list() {
    const before = this.count;
    let guessed = false;
    this.at++;
    try {
      for (let c = this.peek(); c !== ']'; c = this.peek()) {
        if (c === ',') {
          this.at++;
          guessed = false;
          continue;
        }
        const from = this.at;
        PART.lastIndex = from;
        if (c !== '{' && guessed) {
          if (!this.skip(from)) return; // the rest of a text that seemed to have ended
          guessed = false;
          continue;
        }
        if (c !== '{' || PART.test(this.text)) {
          if (this.count > before) this.unclosed = true; // the list was never closed, and other text or the next part follows
          else if (c !== '{') throw new Wrong(); // another kind of list
          return;
        }
        this.guessing = false;
        try {
          const fields = this.object(1);
          if (like(fields)) guessed = this.add(fields);
          else this.lose(from);
        } catch (e) {
          if (!(e instanceof Wrong)) throw e;
          this.lose(from);
          this.budget -= this.at - from;
          if (!this.skip(from)) return;
        }
      }
      this.at++;
    } catch (e) {
      if (!(e instanceof Cut)) throw e;
      this.cutOff = true;
    }
  }

  /** Whether there are questions here, on their own or in a list. */
  start(): boolean {
    const from = this.at;
    const before = this.count;
    let listed = false;
    const fields: Fields = new Map();
    this.guessing = false;
    try {
      if (this.text[from] === '[') this.list();
      else this.object(0, fields, () => void (listed = true));
    } catch (e) {
      if (!(e instanceof Cut || e instanceof Wrong)) throw e;
      if (!listed && like(fields)) {
        if (e instanceof Cut) return (this.cutOff = true);
        this.lose(from);
        this.at = from + 1;
        return true;
      }
      return this.count > before;
    }
    if (!listed && like(fields)) this.add(fields);
    return this.count > before || (listed && this.cutOff);
  }

  /** Every place where questions can start, so text around them and answers in several parts do not matter. */
  all() {
    const open = /[{[]/g;
    for (let found; this.budget > 0 && !this.cutOff && (found = open.exec(this.text)); ) {
      this.at = found.index;
      const good = this.start();
      this.budget -= Math.max(1, this.at - found.index);
      if (good) open.lastIndex = Math.max(this.at, found.index + 1);
      else this.cutOff = false; // only an open bracket in the text
    }
    this.cutOff ||= this.unclosed;
  }
}

/** What no text needs: characters that cannot be seen, and halves of characters. Those that a lost backslash leaves behind stay, so it can be seen. */
const tidy = (text: string) =>
  text.replace(/\r\n/g, '\n').replace(/[\0-\x07\x0b\x0e-\x1f\x7f]/g, '').replace(/\p{Surrogate}/gu, '\ufffd');

function toQuestion(fields: Fields, { limits, types }: Rules): Omit<Found, 'number' | 'guessed'> {
  let cut = false;
  const text = (value: unknown, limit: number) => {
    const all = typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
    if (all.length > 4 * limit) cut = true;
    return tidy(all.slice(0, 4 * limit));
  };
  const list = fields.get('options');
  const most = 2 * mostOptions(types);
  let options = Array.isArray(list) ? list.slice(0, most).map((option) => text(option, limits.option)) : [];
  if (Array.isArray(list) && list.length > most) cut = true;

  const [yes, no] = id.editor.trueFalse;
  const twoWords = options.length === 2 && options[0].trim().toLowerCase() === yes.toLowerCase() && options[1].trim().toLowerCase() === no.toLowerCase();
  const named = fields.get('type');
  const type = typeof named === 'string' && named.trim() ? named.trim().toLowerCase().replace(/[\s-]+/g, '_').slice(0, 60) : twoWords ? 'true_false' : offered[0];
  const correct = fields.get('correct');
  if (type === 'true_false' && options.length === 0) options = [yes, no];
  return {
    q: {
      type, text: text(fields.get('text'), limits.text), options,
      correct: type === 'true_false' && typeof correct === 'boolean' && options[0].trim().toLowerCase() === yes.toLowerCase() ? (correct ? 1 : 2) : place(correct, options, type),
      explanation: text(fields.get('explanation'), limits.explanation),
    },
    ...(cut && { cut }),
  };
}

/** Options that a letter can also mean by how they start: "B" is Benar, or option B, which is Salah. */
const TRUTH = [...id.editor.trueFalse, 'true', 'false'].map((word) => word.toLowerCase());

/** The number of the correct option. Its letter or its exact text will do, as long as it can mean only one of them. Otherwise 0, so the teacher marks it. */
function place(correct: unknown, options: string[], type: string): number {
  if (typeof correct === 'number') return Number.isSafeInteger(correct) && correct > 0 ? correct : 0;
  if (typeof correct !== 'string') return 0;
  const said = correct.trim();
  const same = options.flatMap((option, i) => (option.trim() === said ? [i + 1] : []));
  const letter = /^[A-Za-z]$/.test(said) ? said.toLowerCase() : null;
  const starts = options.flatMap((option, i) => {
    const word = option.trim().toLowerCase();
    return letter && word.startsWith(letter) && (type === 'true_false' || TRUTH.includes(word)) ? [i + 1] : [];
  });
  const number = /^0*[1-9]\d?$/.test(said) ? Number(said) : letter ? letter.charCodeAt(0) - 96 : 0;
  const meant = new Set([...same, ...starts, ...(number && (number <= options.length || /\d/.test(said)) ? [number] : [])]);
  return meant.size === 1 ? [...meant][0] : 0;
}

/** Whether it is one of the examples in the prompt, exactly. The teacher may have copied the whole chat. */
function isExample(fields: Fields, rules: Rules): boolean {
  return examples.some((own) => own.get('text') === fields.get('text') && JSON.stringify(toQuestion(own, rules).q) === JSON.stringify(toQuestion(fields, rules).q));
}

export function readAnswer(answer: string, rules: Rules): Answer {
  if (!answer.trim()) return { ok: false, reason: 'empty' };
  if (answer.length > longestAnswer(rules)) return { ok: false, reason: 'too_long' };
  // Some apps make every quote round.
  const round = !/[{[,]\s*"/.test(answer) && /[{[]\s*[“”„]/.test(answer);
  const text = round ? answer.replace(/[“”„]/g, '"') : answer;
  const reader = new Reader(text);
  reader.all();
  const { lost, cutOff } = reader;
  const found = reader.found.filter(({ fields }) => !isExample(fields, rules));
  const left = reader.found.length - found.length;
  if (!found.length) {
    const reason = lost.length ? 'unreadable' : cutOff ? 'cut_off' : left ? 'prompt' : !/[{[]/.test(text) ? 'no_json' : /"(?:text|options)"/.test(text) ? 'unreadable' : 'no_questions';
    return { ok: false, reason };
  }
  const kept = found.slice(0, rules.limits.questions);
  const fromZero = found.some(({ fields }) => /^0+$/.test(String(fields.get('correct'))));
  return {
    ok: true,
    questions: kept.map(({ number, fields, guessed }) => ({ number, ...toQuestion(fields, rules), ...(guessed && { guessed }), ...(fromZero && { fromZero }) })),
    lost, cutOff,
    more: found.length - kept.length,
    ...(left && { examples: left }),
  };
}
