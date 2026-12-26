// One control for each type of setting. None of them knows a single setting.
import { Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { RichText } from '../../rich/RichText';
import { cn } from '../../shared';
import { id as words } from '../../strings';
import type { Definition, SettingProblem, SettingsPage } from '../../types';
import { later } from '../editor/parts';
import { Area, Note, QuestionForm } from '../editor/QuestionForm';
import { changeType, check, type Question, removeOption } from '../editor/questions.ts';
import { HostButton } from '../HostButton';
import { asLevels, parseNumber, type TypedLevel } from './values.ts';

const t = words.settings;
const field = 'min-h-12 rounded-xl border-2 border-mute/70 bg-surface px-3 text-lg aria-invalid:border-bad';

export interface ControlProps {
  def: Definition;
  value: unknown;
  /** Of the field, for its label. */
  id: string;
  /** The ids of its help and problems. */
  describedBy?: string;
  problems: SettingProblem[];
  say: (problem: SettingProblem) => string;
  onChange: (value: unknown) => void;
  /** A part was removed, so the host can get it back. */
  onRemove: (value: unknown, name: string) => void;
  /** When each level pays best, or null while that is not known yet. */
  ranges: SettingsPage['ranges'] | null;
  rules: Pick<SettingsPage, 'limits' | 'types'>;
  /** For a question: whether its form is open. Only one is at a time, because its fields have fixed names. */
  open: boolean;
  onOpen: (open: boolean) => void;
}

const controls: Record<string, (props: ControlProps) => ReactNode> = { bool: Switch, int: Int, enum: Enum, text: Text, levels: Levels, question: Warmup };
/** These need the whole width. */
export const wide = ['text', 'levels', 'question'];

export function Control(props: ControlProps) {
  const One = controls[props.def.type];
  return One ? <One {...props} /> : <p className="text-mute">{t.unknownType}</p>;
}

function Switch({ value, id, describedBy, onChange }: ControlProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <span aria-hidden className="text-mute">
        {value ? t.on : t.off}
      </span>
      <input
        type="checkbox"
        role="switch"
        id={id}
        checked={value === true}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.checked)}
        className="relative h-8 w-14 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-mute bg-surface before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-mute checked:border-accent checked:bg-accent checked:before:left-7 checked:before:bg-on-accent"
      />
    </label>
  );
}

/** Text while typing, because "−" and "1.000" are not numbers yet or not in the way the server writes them. */
function NumberInput({ value, onChange, negative, className, ...rest }: {
  id: string;
  value: unknown;
  onChange: (value: number | string) => void;
  negative: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-invalid'?: true;
  'aria-describedby'?: string;
}) {
  const [typed, setTyped] = useState('');
  const shown = parseNumber(typed) === value ? typed : String(value ?? '').replace(/^-/, '−');
  return (
    <input
      {...rest}
      name={rest.id}
      value={shown}
      // The number keyboard of an iPhone has no minus.
      inputMode={negative ? 'text' : 'numeric'}
      autoComplete="off"
      onChange={(e) => {
        setTyped(e.target.value);
        onChange(parseNumber(e.target.value));
      }}
      className={cn(field, 'tabular-nums', className)}
    />
  );
}

function Int({ def, value, id, describedBy, problems, onChange }: ControlProps) {
  /** The number from before, so trying "no limit" out loses nothing. */
  const last = useRef<unknown>(null);
  const empty = value === null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
      {!empty && (
        <span className="flex items-center gap-2">
          <NumberInput
            id={id}
            value={value}
            negative={(def.min ?? 0) < 0}
            onChange={onChange}
            aria-invalid={problems.length > 0 || undefined}
            aria-describedby={describedBy}
            className="w-24"
          />
          {def.unit}
        </span>
      )}
      {def.null_label && (
        <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
          <input
            type="checkbox"
            id={empty ? id : `${id}-none`}
            aria-label={empty ? `${def.label}: ${def.null_label}` : undefined}
            aria-describedby={empty ? describedBy : undefined}
            checked={empty}
            onChange={() => {
              if (!empty) last.current = value;
              onChange(empty ? (last.current ?? def.default ?? def.start ?? def.min) : null);
              later(id);
            }}
            className="size-6 shrink-0 accent-accent"
          />
          {def.null_label}
        </label>
      )}
    </div>
  );
}

function Enum({ def, value, id, describedBy, problems, onChange }: ControlProps) {
  const known = def.values?.some((v) => v.value === value);
  return (
    <select id={id} value={String(value)} aria-invalid={problems.length > 0 || undefined} aria-describedby={describedBy} onChange={(e) => onChange(e.target.value)} className={cn(field, 'w-full truncate')}>
      {!known && <option value={String(value)}>{String(value)}</option>}
      {def.values?.map((v) => (
        <option key={v.value} value={v.value}>
          {v.label}
        </option>
      ))}
    </select>
  );
}

function Text({ value, id, describedBy, problems, onChange }: ControlProps) {
  return (
    <Area
      id={id}
      name={id}
      rows={1}
      autoComplete="off"
      value={String(value ?? '')}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={problems.length > 0 || undefined}
      aria-describedby={describedBy}
      className={cn(field, 'block w-full resize-none py-2.5 field-sizing-content')}
    />
  );
}

function Levels({ def, value, id, problems, say, onChange, onRemove, ranges }: ControlProps) {
  const levels = asLevels(value);
  const edit = (i: number, change: Partial<TypedLevel>) => onChange(levels.map((l, j) => (j === i ? { ...l, ...change } : l)));
  const add = () => {
    const { correct, wrong } = levels.at(-1) ?? { correct: 0, wrong: 0 };
    onChange([...levels, { label: '', correct, wrong }]);
    later(`${id}-${levels.length + 1}-label`);
  };
  return (
    <div id={id} tabIndex={-1} role="group" aria-label={def.label}>
      <ol className="space-y-2.5">
        {levels.map((level, i) => {
          const at = `${id}-${i + 1}`;
          const wrong = problems.filter((p) => p.level === i + 1);
          const input = (name: 'label' | 'correct' | 'wrong', label: string, className: string) => {
            const mine = wrong.some((p) => p.field === name);
            const shared = { id: `${at}-${name}`, 'aria-label': `${t.level(i + 1)}: ${label}`, 'aria-invalid': mine || undefined, 'aria-describedby': wrong.length > 0 ? `${at}-note` : undefined } as const;
            return (
              <div className={className}>
                <span aria-hidden className="mb-1 block text-mute">
                  {label}
                </span>
                {name === 'label' ? (
                  <input {...shared} name={shared.id} autoComplete="off" value={String(level.label ?? '')} onChange={(e) => edit(i, { label: e.target.value })} className={cn(field, 'w-full font-semibold')} />
                ) : (
                  <NumberInput {...shared} value={level[name]} negative={(def.min ?? 0) < 0} onChange={(v) => edit(i, { [name]: v })} className="w-full" />
                )}
              </div>
            );
          };
          return (
            <li key={i} className="rounded-xl bg-bar/50 p-3">
              <div className="grid grid-cols-[1fr_1fr_2.75rem] items-end gap-2.5 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_2.75rem]">
                {input('label', t.levelLabel, 'max-sm:col-span-2')}
                <div className="flex h-12 items-center sm:order-last">
                  {levels.length > (def.min_items ?? 0) && (
                    <HostButton
                      aria-label={t.levelRemove(level.label || String(i + 1))}
                      onClick={() => onRemove(levels.filter((_, j) => j !== i), t.levelRemoved(level.label))}
                      className="size-11 px-0! text-mute"
                    >
                      <Trash2 aria-hidden className="size-5" />
                    </HostButton>
                  )}
                </div>
                {input('correct', words.host.ifRight, 'max-sm:col-start-1')}
                {input('wrong', words.host.ifWrong, '')}
              </div>
              {wrong.length > 0 ? (
                <div id={`${at}-note`} className="mt-2 space-y-1">
                  {[...new Set(wrong.map(say))].map((text) => (
                    <Note key={text} blocked>
                      {text}
                    </Note>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-pretty text-mute">{ranges?.[i] ? words.range({ range: ranges[i] }) : t.rangeLater}</p>
              )}
            </li>
          );
        })}
      </ol>
      {levels.length < (def.max_items ?? 0) ? (
        <HostButton onClick={add} className="mt-1 -ml-3 px-3! text-accent">
          <Plus aria-hidden className="size-5" /> {t.levelAdd}
        </HostButton>
      ) : (
        <p className="mt-2 text-mute">{t.levelsFull(def.max_items ?? 0)}</p>
      )}
    </div>
  );
}

const isQuestion = (value: unknown): value is Question => typeof value === 'object' && value !== null && Array.isArray((value as Question).options);

function Warmup({ def, value, id, describedBy, onChange, onRemove, rules, open, onOpen }: ControlProps) {
  /** The options of the other type, so trying a type out loses nothing. */
  const [other, setOther] = useState<Pick<Question, 'options' | 'correct'>>();
  const q = (isQuestion(value) ? value : def.default) as Question;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="min-w-0 flex-auto break-words">
          <RichText text={q.text} />
        </p>
        <HostButton id={id} aria-label={`${open ? t.questionClose : t.questionOpen}: ${def.label}`} aria-expanded={open} aria-describedby={describedBy} onClick={() => onOpen(!open)} className="-mx-3 px-3! text-accent">
          {open ? t.questionClose : t.questionOpen}
        </HostButton>
      </div>
      {open && (
        <div className="mt-2 rounded-xl bg-surface p-3 pt-1 md:p-5 md:pt-2">
          <QuestionForm
            alone
            question={q}
            rules={rules}
            problems={check(q, rules)}
            index={0}
            total={1}
            quiet={false}
            lostCorrect={false}
            onChange={onChange}
            onType={(type) => {
              const next = changeType({ key: 0, q, other }, type, rules);
              setOther(next.other);
              onChange(next.q);
            }}
            onRemoveOption={(i) => onRemove(removeOption(q, i), words.editor.optionDeleted(words.editor.quote(q.options[i])))}
            onRemoveSetting={() => {}}
            onMove={() => {}}
            onDelete={() => {}}
          />
        </div>
      )}
    </div>
  );
}
