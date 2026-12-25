// Pure rules of the editor. The same codes as server/internal/settings and server/internal/library.

export type QuestionType = 'multiple_choice' | 'true_false';

export interface Question {
  type: QuestionType;
  text: string;
  options: string[];
  /** 1 is the first option; 0 means that none is marked yet. */
  correct: number;
  explanation: string;
  /** Not shown by the editor, and always sent back. */
  settings?: Record<string, unknown>;
}

export interface Issue {
  code:
    | 'text_missing' | 'options_too_few' | 'option_empty' | 'correct_missing'
    | 'options_too_many' | 'correct_invalid' | 'text_too_long' | 'option_too_long' | 'explanation_too_long';
  option?: number;
}

export const limits = { questions: 100, text: 2000, option: 300, explanation: 2000 };
export const types: Record<QuestionType, { min: number; max: number }> = {
  multiple_choice: { min: 2, max: 6 },
  true_false: { min: 2, max: 2 },
};

const draftCodes = ['text_missing', 'options_too_few', 'option_empty', 'correct_missing'];
/** A draft can be saved but not played. Anything else cannot be saved. */
export const isDraft = (issue: Issue) => draftCodes.includes(issue.code);

/** Characters as the server counts them, so one emoji is not two. */
export const length = (text: string) => [...text].length;

export function check(q: Question): Issue[] {
  const list: Issue[] = [];
  const { min, max } = types[q.type];
  if (q.options.length < min) list.push({ code: 'options_too_few' });
  if (q.options.length > max) list.push({ code: 'options_too_many' });
  if (!q.text.trim()) list.push({ code: 'text_missing' });
  if (length(q.text) > limits.text) list.push({ code: 'text_too_long' });
  q.options.forEach((option, i) => {
    if (!option.trim()) list.push({ code: 'option_empty', option: i + 1 });
    if (length(option) > limits.option) list.push({ code: 'option_too_long', option: i + 1 });
  });
  if (q.correct === 0) list.push({ code: 'correct_missing' });
  else if (q.correct < 0 || q.correct > q.options.length) list.push({ code: 'correct_invalid' });
  if (length(q.explanation) > limits.explanation) list.push({ code: 'explanation_too_long' });
  return list;
}

/** index starts at 0. Removing the correct option leaves none marked; the others stay marked as they were. */
export function removeOption<Q extends Question>(q: Q, index: number): Q {
  const at = index + 1;
  return {
    ...q,
    options: q.options.filter((_, i) => i !== index),
    correct: q.correct === at ? 0 : q.correct > at ? q.correct - 1 : q.correct,
  };
}

export function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export const emptyQuestion = (): Question => ({ type: 'multiple_choice', text: '', options: ['', '', '', ''], correct: 0, explanation: '' });
export const startOptions = (type: QuestionType) => (type === 'true_false' ? ['Benar', 'Salah'] : ['', '', '', '']);

/** Puts a removed option back, also when the question was edited in the meantime. index starts at 0. */
export function restoreOption<Q extends Question>(q: Q, index: number, text: string, wasCorrect: boolean): Q {
  const at = Math.min(index, q.options.length) + 1;
  return {
    ...q,
    options: q.options.toSpliced(at - 1, 0, text),
    correct: q.correct === 0 ? (wasCorrect ? at : 0) : q.correct >= at ? q.correct + 1 : q.correct,
  };
}

/** Only untouched questions: they are not saved yet. */
export const isBlank = (q: Question) => !q.text.trim() && !q.explanation.trim() && q.correct === 0 && q.options.every((o) => !o.trim());
