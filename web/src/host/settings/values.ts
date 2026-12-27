// Pure rules of the settings screen. It knows the types of settings, but no single setting: those come from the server.
import { id, score } from '../../strings.ts';
import type { Definition, Level, SettingProblem, SettingsPage } from '../../types.ts';

const t = id.settings;

/** Only what differs from the defaults, by key. */
export type Values = Record<string, unknown>;

/** The same text for the same value, whatever the order of its fields. */
export const stable = (value: unknown): string =>
  JSON.stringify(value, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
export const same = (a: unknown, b: unknown) => stable(a) === stable(b);

export const valueOf = (def: Definition, values: Values) => (def.key in values ? values[def.key] : def.default);

export function without(values: Values, ...keys: string[]): Values {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));
}

export const change = (values: Values, def: Definition, value: unknown): Values =>
  same(value, def.default) ? without(values, def.key) : { ...values, [def.key]: value };

/** The host's own words. A preset changes them only when it has its own. */
const words = ['text', 'question'];

/** The values of a quiz after applying a preset: every other setting is what the preset says, or else the default. */
export function applyPreset(values: Values, settings: Definition[], preset: Values): Values {
  const from = ({ key, type }: Definition) => (key in preset ? preset : words.includes(type) && key in values ? values : null);
  return Object.fromEntries(
    settings.flatMap((def) => {
      const source = from(def);
      return source ? [[def.key, source[def.key]]] : [];
    }),
  );
}

/** A text as the server stores it: oneLine in server/internal/settings/schema.go. Not \s, which counts other characters as spaces. */
const oneLine = (text: string) => {
  const line = text.replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S}\p{White_Space}\u200c\u200d]/gu, '').replace(/\p{White_Space}+/gu, ' ').replace(/^ | $/g, '');
  return /[^ \u200c\u200d]/.test(line) ? line : '';
};

/** The values as the server would store them, only for comparing: what the host is typing stays as it is. In a question, spaces matter. */
function asStored(values: Values, settings: Definition[]): Values {
  const clean = (type: string | undefined, value: unknown) => {
    if (type === 'text' && typeof value === 'string') return oneLine(value);
    if (type === 'levels' && Array.isArray(value)) return value.map((l) => (typeof l?.label === 'string' ? { ...l, label: oneLine(l.label) } : l));
    return value;
  };
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => {
      const def = settings.find((d) => d.key === key), now = clean(def?.type, value);
      return def && same(now, def.default) ? [] : [[key, now]];
    }),
  );
}

/** Whether applying it would change nothing. */
export const isActive = (values: Values, settings: Definition[], preset: Values) =>
  same(asStored(applyPreset(values, settings, preset), settings), asStored(values, settings));

/** Whether it holds exactly these values, also the host's own words. Otherwise replacing it makes sense, even while it is active. */
export const isStored = (values: Values, settings: Definition[], preset: Values) => same(asStored(preset, settings), asStored(values, settings));

/** What was typed as a whole number, or the text itself when it is none. The server says what is wrong with that. */
export function parseNumber(text: string): number | string {
  const plain = text.trim().replace(/^[−–]/, '-').replace(/^\+/, '');
  const digits = /^-?\d{1,3}(\.\d{3})+$/.test(plain) ? plain.replaceAll('.', '') : plain;
  return /^-?\d{1,9}$/.test(digits) ? Number(digits) + 0 : text;
}

export interface Section {
  key: string;
  label: string;
  settings: Definition[];
}

type Schema = Pick<SettingsPage, 'groups' | 'settings'>;

/** Every word has to be somewhere in the setting or the name of its group. */
function matches(def: Definition, group: string, query: string) {
  const text = [def.label, def.help, def.unit, def.null_label, group, ...(def.values ?? []).map((v) => v.label)].join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** What the screen shows, in the order of the server. A setting in a group without a name is shown too. */
export function layout({ groups, settings }: Schema, query = ''): { common: Definition[]; more: Section[]; above: Definition[] } {
  const known = new Set(groups.map((g) => g.key));
  const label = (def: Definition) => groups.find((g) => g.key === def.group)?.label ?? t.other;
  const found = settings.filter((def) => matches(def, label(def), query.trim()));
  const more = [...groups, { key: '', label: t.other }].map((g) => ({
    ...g,
    settings: found.filter((def) => !def.common && (known.has(def.group) ? def.group : '') === g.key),
  }));
  return { common: settings.filter((def) => def.common), more: more.filter((s) => s.settings.length > 0), above: query.trim() ? found.filter((def) => def.common) : [] };
}

/** A value in a few words, for beside the setting. Empty when it does not fit. */
export function describe(def: Definition, value: unknown): string {
  if (value === null) return def.null_label ?? '';
  switch (def.type) {
    case 'bool':
      return (value ? t.on : t.off).toLowerCase();
    case 'int':
      return typeof value === 'number' ? [score(value), def.unit].filter(Boolean).join(' ') : '';
    case 'enum':
      return t.quote(def.values?.find((v) => v.value === value)?.label ?? String(value));
    case 'text':
      return t.quote(String(value));
    case 'levels':
      return asLevels(value).map((l) => `${l.label} ${score(Number(l.correct))}/${score(Number(l.wrong))}`).join(', ');
    default:
      return '';
  }
}

/** While a level is being typed, its points can still be text. */
export type TypedLevel = { label: string } & Record<Exclude<keyof Level, 'label' | 'range'>, number | string>;
export const asLevels = (value: unknown): TypedLevel[] => (Array.isArray(value) ? value.map((l) => ({ ...l })) : []);

/** The setting that keeps this one from doing anything now, or null. */
export function notUsed(def: Definition, settings: Definition[], values: Values): Definition | null {
  const other = def.needs && settings.find((d) => d.key === def.needs!.key);
  return other && !def.needs!.in.some((v) => same(v, valueOf(other, values))) ? other : null;
}

/** The answer to a save: which values it was about, and what was wrong with them. */
export interface Reported {
  sent: Values;
  problems: SettingProblem[];
}

/** The problems that still count: a value that was changed since then has not been looked at yet. */
export const current = ({ sent, problems }: Reported, values: Values) =>
  problems.filter((p) => [p.setting, p.other].every((key) => !key || same(sent[key], values[key])));

/**
 * Whether what the server said about a setting, such as its advice, is about the value on the page. When it refused that value, it speaks about the
 * stored one instead, also after the other setting of a pair was changed.
 */
export const isAbout = ({ sent, problems }: Reported, values: Values, key: string) =>
  same(sent[key], values[key]) && !problems.some((p) => p.setting === key);

/** What is wrong, said beside its field. */
export function explain(problem: SettingProblem, settings: Definition[]): string {
  const find = (key?: string) => settings.find((d) => d.key === key);
  const def = find(problem.setting);
  const other = find(problem.other)?.label ?? '';
  switch (problem.code) {
    case 'number_invalid':
    case 'out_of_range':
      return def ? t.numberFrom(def.min ?? 0, def.max ?? 0, def.unit ?? '') : t.problems.other;
    case 'levels_count':
      return t.levelsCount(def?.min_items ?? 0, def?.max_items ?? 0);
    case 'label_too_long':
      return t.tooLong(def?.max_label ?? 0);
    case 'text_too_long':
      if (def?.type === 'text') return t.tooLong(def.max ?? 0);
      break;
    case 'above_other':
      return t.above(other);
    case 'below_other':
      return t.below(other);
  }
  if (def?.type === 'question') return t.problems.question;
  return t.problems[problem.code] ?? t.problems.other;
}
