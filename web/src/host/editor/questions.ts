// Pure rules of the editor. The same codes as server/internal/settings and server/internal/library.
import { id } from '../../strings.ts';
import type { Issue as Reported, PhoneRules, QuizContent } from '../../types.ts';

const t = id.editor;

export interface Question {
  type: string;
  text: string;
  options: string[];
  /** 1 is the first option; 0 means that none is marked yet. */
  correct: number;
  explanation: string;
  /** The key of its image. */
  image?: string;
  /** Not shown by the editor, and always sent back, like every field that this page does not know. */
  settings?: Record<string, unknown>;
}

export type Issue = Omit<Reported, 'question'>;
/** How long a quiz may be, which types there are, how phones show it, and where images go. The server decides it. */
export type Rules = Pick<QuizContent, 'limits' | 'types' | 'phone' | 'host' | 'images'>;

/** The types that this page can offer, in this order. */
export const offered = ['multiple_choice', 'true_false'];

const draftCodes = ['text_missing', 'options_too_few', 'option_empty', 'correct_missing'];
/** A draft can be saved but not played. Anything else cannot be saved. */
export const isDraft = (issue: Issue) => draftCodes.includes(issue.code);

/** Characters as the server counts them, so one emoji is not two. */
export const length = (text: string) => [...text].length;

/** How many options a type may have, or undefined for one that the server does not know. A pasted type can have any name, also "constructor". */
export const sizeOf = ({ types }: Pick<Rules, 'types'>, type: string) => (Object.hasOwn(types, type) ? types[type] : undefined);

/** What this page can see by itself. A wrong setting is only known to the server. */
export function check(q: Question, rules: Rules): Issue[] {
  const { limits } = rules;
  const list: Issue[] = [];
  const size = sizeOf(rules, q.type);
  if (!size) list.push({ code: 'type_unknown' });
  else if (q.options.length < size.min) list.push({ code: 'options_too_few' });
  else if (q.options.length > size.max) list.push({ code: 'options_too_many' });
  if (!q.text.trim()) list.push({ code: 'text_missing' });
  if (length(q.text) > limits.text) list.push({ code: 'text_too_long' });
  q.options.slice(0, size?.max ?? 0).forEach((option, i) => {
    if (!option.trim()) list.push({ code: 'option_empty', option: i + 1 });
    if (length(option) > limits.option) list.push({ code: 'option_too_long', option: i + 1 });
  });
  if (q.correct === 0) list.push({ code: 'correct_missing' });
  else if (q.correct < 0 || q.correct > q.options.length) list.push({ code: 'correct_invalid' });
  if (length(q.explanation) > limits.explanation) list.push({ code: 'explanation_too_long' });
  return list;
}

export interface Entry {
  key: number;
  q: Question;
  /** Just added and still open: it is not blamed for being empty. */
  fresh?: boolean;
  /** The options of the other type, so trying a type out loses nothing. */
  other?: Pick<Question, 'options' | 'correct'>;
  /** What the server said about `q`. */
  reported?: { q: Question; issues: Issue[] };
}

/** The server shortens a long name of a setting. */
export const settingKeys = (q: Question, name: string) => Object.keys(q.settings ?? {}).filter((key) => key === name || (name.length >= 60 && key.startsWith(name)));

/** All problems of a question. What only the server can see stays until the question no longer has it. */
export function problems({ q, reported }: Entry, rules: Rules): Issue[] {
  const own = check(q, rules);
  const more = reported?.issues.filter((i) => !own.some((o) => o.code === i.code && o.option === i.option) && (i.setting ? settingKeys(q, i.setting).length > 0 : reported.q === q)) ?? [];
  return [...own, ...more];
}

export const inQuestion = (issues: Reported[] | undefined, number: number): Issue[] => (issues ?? []).filter((i) => i.question === number).map(({ question: _, ...issue }) => issue);

/** Which question of a refused save has which problems. Questions may have moved since it was sent. */
export function report(list: Entry[], sent: string, issues: Reported[]): Entry[] {
  const refused = (JSON.parse(sent) as Question[]).flatMap((q, i) => {
    const found = inQuestion(issues, i + 1);
    return found.length ? [{ text: JSON.stringify(q), found }] : [];
  });
  return list.map((entry) => {
    const text = JSON.stringify(entry.q);
    const match = refused.find((r) => r.text === text);
    return match ? { ...entry, reported: { q: entry.q, issues: match.found } } : entry;
  });
}

/** What is sent. A new question that nobody touched is not worth a draft yet. */
export const content = (list: Entry[]) => JSON.stringify(list.filter((e) => !(e.fresh && isBlank(e.q))).map(({ q }) => q));

/** index starts at 0. Removing the correct option leaves none marked; the others stay marked as they were. */
export function removeOption<Q extends Question>(q: Q, index: number): Q {
  const at = index + 1;
  return {
    ...q,
    options: q.options.filter((_, i) => i !== index),
    correct: q.correct === at ? 0 : q.correct > at ? q.correct - 1 : q.correct,
  };
}

/** Puts a removed option back, also when the question was edited in the meantime. index starts at 0. */
export function restoreOption<Q extends Question>(q: Q, index: number, text: string, wasCorrect: boolean): Q {
  const at = Math.min(index, q.options.length) + 1;
  return {
    ...q,
    options: q.options.toSpliced(at - 1, 0, text),
    correct: q.correct === 0 ? (wasCorrect ? at : 0) : q.correct >= at ? q.correct + 1 : q.correct,
  };
}

/** Without a key, the question has no image, and is again as if it never had one. */
export function setImage({ image: _, ...rest }: Question, image?: string): Question {
  return image ? { ...rest, image } : rest;
}

export function removeSetting<Q extends Question>(q: Q, name: string): Q {
  const gone = settingKeys(q, name);
  const { settings, ...rest } = q;
  const left = Object.entries(settings ?? {}).filter(([key]) => !gone.includes(key));
  return (left.length ? { ...rest, settings: Object.fromEntries(left) } : rest) as Q;
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** A new question starts with four options, when its type may have that many. */
export const startOptions = (type: string, rules: Rules) => {
  const { min, max } = sizeOf(rules, type) ?? { min: 0, max: 4 };
  return type === 'true_false' ? [...t.trueFalse] : Array<string>(Math.max(min, Math.min(max, 4))).fill('');
};

export const emptyQuestion = (rules: Rules): Question => ({ type: offered[0], text: '', options: startOptions(offered[0], rules), correct: 0, explanation: '' });

export function changeType(entry: Entry, type: string, rules: Rules): Entry {
  const { q, other } = entry;
  if (type === q.type) return entry;
  const kept = { options: q.options, correct: q.correct };
  // From a type that this server cannot play, the options are worth more than empty ones.
  const fits = !other && !sizeOf(rules, q.type) && type === offered[0] && q.options.length > 0;
  return { ...entry, q: { ...q, type, ...(other ?? (fits ? kept : { options: startOptions(type, rules), correct: 0 })) }, other: fits ? undefined : kept };
}

/** Only untouched questions: they are not saved yet. */
export const isBlank = (q: Question) => !q.image && !q.text.trim() && !q.explanation.trim() && q.correct === 0 && q.options.every((o) => !o.trim());

/** What is wrong, said beside its field. */
export function explain(issue: Issue, q: Question, rules: Rules): string {
  const { limits } = rules;
  const size = sizeOf(rules, q.type);
  const over = (text: string, limit: number) => t.over(length(text) - limit, limit);
  switch (issue.code) {
    case 'option_empty':
      return q.options.length > (size?.min ?? 0) ? t.issues.optionEmptyExtra : t.issues.option_empty;
    case 'options_too_few':
      return t.tooFew(size?.min ?? 0);
    case 'options_too_many':
      return t.tooMany(size?.max ?? 0);
    case 'text_too_long':
      return over(q.text, limits.text);
    case 'option_too_long':
      return over(q.options[issue.option! - 1] ?? '', limits.option);
    case 'explanation_too_long':
      return over(q.explanation, limits.explanation);
    case 'setting_invalid':
      return t.settingInvalid(t.settings[issue.setting ?? ''] ?? issue.setting ?? '');
    default:
      return t.issues[issue.code] ?? t.issues.other;
  }
}

/** One line about a whole question, or nothing when it is finished. It needs only the problems, so the start page can use it too. */
export function summary(issues: Issue[]): { text: string; blocked: boolean } | null {
  if (!issues.length) return null;
  const blocked = issues.filter((i) => !isDraft(i));
  const about = blocked.length ? blocked : issues;
  const options = about.filter((i) => i.option);
  const names = about.map((i) => (i.option ? (options.length > 2 ? t.optionCount(options.length) : t.option(i.option - 1)) : (t.parts[i.code] ?? t.parts.other)));
  const kind = !blocked.length ? t.missing : blocked.every((i) => i.code.endsWith('_too_long')) ? t.tooLong : t.wrong;
  return { text: kind([...new Set(names)]), blocked: blocked.length > 0 };
}

/** How a phone shows this question: by its own rules, then by those of the quiz. What is not known is left out: no clock, no extra points. */
export function phoneRules(q: Question, issues: Issue[], { phone }: Rules): PhoneRules {
  const quiz = phone ?? { time_limit: null, multiplier: 1, question_on_phone: true };
  const own = (name: string) => (issues.some((i) => i.code === 'setting_invalid' && i.setting === name) ? undefined : q.settings?.[name]);
  const whole = (value: unknown, min: number): value is number => Number.isInteger(value) && (value as number) >= min;
  const limit = own('time_limit');
  const multiplier = own('points.multiplier');
  return {
    ...quiz,
    time_limit: limit === null || whole(limit, 1) ? limit : quiz.time_limit,
    multiplier: whole(multiplier, 0) ? multiplier : quiz.multiplier,
  };
}
