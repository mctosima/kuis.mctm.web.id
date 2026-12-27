import { ArrowDown, ArrowUp, Check, CircleAlert, PencilLine, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, type TextareaHTMLAttributes, useLayoutEffect, useRef } from 'react';
import { hasMath, parse } from '../../rich/parse.ts';
import { cn, Letter } from '../../shared';
import { id as words } from '../../strings';
import { HostButton } from '../HostButton';
import { later } from './parts';
import { MathNote, RichHelp } from './RichHelp';
import { explain, isDraft, type Issue, length, offered, type Question, sizeOf, type Rules } from './questions.ts';

const t = words.editor;

/** Problems with a place of their own. Anything else, from a newer server, is said at the top. */
const placed = [
  'text_missing', 'text_too_long', 'explanation_too_long', 'correct_missing', 'correct_invalid', 'options_too_few', 'options_too_many',
  'type_unknown', 'setting_invalid', 'option_empty', 'option_too_long', 'image_missing',
];

/** The two types look like one switch. */
const kind =
  'flex min-h-11 cursor-pointer items-center rounded-lg px-4 has-checked:bg-ground has-checked:font-semibold has-checked:text-ember dark:has-checked:bg-accent dark:has-checked:text-on-accent has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent';
const field = 'block w-full resize-none rounded-xl field-sizing-content placeholder:text-mute placeholder:opacity-100';

const grows = CSS.supports('field-sizing', 'content');

/** As high as its text, also in browsers that cannot do that by themselves. */
export function Area(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const area = ref.current!;
    const y = scrollY;
    area.style.height = 'auto';
    area.style.height = `${area.scrollHeight}px`;
    if (scrollY !== y) scrollTo(scrollX, y); // the page was shorter for a moment
  };
  useLayoutEffect(() => {
    if (!grows) fit();
  }, [props.value]);
  useLayoutEffect(() => {
    if (grows) return;
    let width = 0;
    const watch = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width !== width) fit();
      width = contentRect.width;
    });
    watch.observe(ref.current!);
    return () => watch.disconnect();
  }, []);
  return <textarea ref={ref} {...props} />;
}

/** Two looks: something is still missing, or this can never be saved. Each has its own icon and words. */
export function Note({ id, blocked, children }: { id?: string; blocked?: boolean; children: ReactNode }) {
  const Icon = blocked ? CircleAlert : PencilLine;
  return (
    <span id={id} className={cn('flex items-start gap-2 text-base font-medium text-pretty', blocked ? 'text-bad' : 'text-accent')}>
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}

function Counter({ text, limit }: { text: string; limit: number }) {
  const n = length(text);
  if (n < limit * 0.8 || n > limit) return null; // over the limit, the note says it
  return <p className="mt-1 text-mute tabular-nums">{t.count(n, limit)}</p>;
}

/** Only a text with a formula can have a note about it. */
const formula = (text: string) => hasMath(parse(text));

interface Props {
  question: Question;
  rules: Rules;
  /** What is wrong with it. */
  problems: Issue[];
  index: number;
  total: number;
  /** A question that was just added is not blamed for being empty. */
  quiet: boolean;
  /** The option that was marked correct has been removed. */
  lostCorrect: boolean;
  /** Opens the phone preview, where it does not stand beside the question. */
  preview?: ReactNode;
  /** The field for its image. A question that is not in a quiz has none. */
  picture?: ReactNode;
  onChange: (next: Question) => void;
  onType: (type: string) => void;
  onRemoveOption: (index: number) => void;
  onRemoveSetting: (name: string) => void;
  onMove: (to: number) => void;
  onDelete: () => void;
  /** A question that is not in a list, so it cannot be moved or deleted. */
  alone?: boolean;
  /** Starts the id of every field, for a second form on the same page. */
  prefix?: string;
}

export function QuestionForm({ question: q, rules, problems, index, total, quiet, lostCorrect, preview, picture, onChange, onType, onRemoveOption, onRemoveSetting, onMove, onDelete, alone, prefix = 'q' }: Props) {
  const { limits, types } = rules;
  const issues = problems.filter((i) => !quiet || !isDraft(i));
  const find = (codes: string[], option?: number) => issues.find((i) => codes.includes(i.code) && i.option === option);
  const textIssue = find(['text_missing', 'text_too_long']);
  const explanationIssue = find(['explanation_too_long']);
  const correctIssue = find(['correct_missing', 'correct_invalid']);
  const countIssue = find(['options_too_few', 'options_too_many']);
  const typeIssue = find(['type_unknown']);
  const settingIssue = issues.find((i) => i.code === 'setting_invalid');
  const otherIssue = issues.find((i) => !placed.includes(i.code));
  // A type that cannot be played has no limits. Its options stay as they are.
  const { min, max } = sizeOf(rules, q.type) ?? { min: q.options.length, max: q.options.length };
  const big = length(q.text) <= 90;

  const add = () => {
    onChange({ ...q, options: [...q.options, ''] });
    later(`${prefix}-option-${q.options.length + 1}`);
  };

  const input = (i: number, option: string, issue: ReturnType<typeof find>) => (
    <div className="min-w-0 flex-1">
      <Area
        id={`${prefix}-option-${i + 1}`}
        name={`${prefix}-option-${i + 1}`}
        rows={1}
        autoComplete="off"
        placeholder={t.optionHint(i)}
        value={option}
        onChange={(e) => onChange({ ...q, options: q.options.map((o, j) => (j === i ? e.target.value : o)) })}
        aria-label={t.optionLabel(i)}
        aria-invalid={issue ? true : undefined}
        aria-describedby={cn(issue && `${prefix}-option-${i + 1}-note`, formula(option) && `${prefix}-option-${i + 1}-math`) || undefined}
        className={cn(field, 'py-3.5 text-xl font-medium')}
      />
      <Counter text={option} limit={limits.option} />
      <MathNote id={`${prefix}-option-${i + 1}-math`} text={option} className="pb-3" />
      {issue && (
        <div className="pb-3">
          <Note id={`${prefix}-option-${i + 1}-note`} blocked={!isDraft(issue)}>
            {explain(issue, q, rules)}
          </Note>
        </div>
      )}
    </div>
  );
  const bin = (i: number) =>
    q.options.length > min && (
      <HostButton aria-label={t.optionDelete(i)} onClick={() => onRemoveOption(i)} className="size-11 shrink-0 px-0! text-mute">
        <Trash2 aria-hidden className="size-5" />
      </HostButton>
    );
  const right = (
    <span className="flex items-center gap-1.5 font-semibold text-good">
      <Check aria-hidden strokeWidth={3} className="size-5" /> {t.correct}
    </span>
  );

  return (
    <div>
      <div className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-1', alone && 'hidden')}>
        <h2 id={`${prefix}-title`} tabIndex={-1} className="text-lg font-semibold tabular-nums">
          {words.questionOf(index + 1, total)}
        </h2>
        <div className="-mx-3 flex">
          <HostButton aria-label={t.upLabel} aria-disabled={index === 0} onClick={() => index > 0 && onMove(index - 1)} className="px-3!">
            <ArrowUp aria-hidden className="size-5" /> {t.up}
          </HostButton>
          <HostButton aria-label={t.downLabel} aria-disabled={index === total - 1} onClick={() => index < total - 1 && onMove(index + 1)} className="px-3!">
            <ArrowDown aria-hidden className="size-5" /> {t.down}
          </HostButton>
          <HostButton aria-label={t.deleteLabel} onClick={onDelete} className="px-3! text-bad">
            <Trash2 aria-hidden className="size-5" /> {t.delete}
          </HostButton>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <fieldset id={`${prefix}-type`} tabIndex={-1} className="min-w-0" aria-describedby={typeIssue && `${prefix}-type-note`}>
          <legend className="sr-only">{t.type}</legend>
          <div className="inline-flex max-w-full rounded-xl bg-bar p-1">
            {offered.filter((type) => types[type]).map((type) => (
              <label key={type} className={kind}>
                <input type="radio" name={`${prefix}-type`} checked={q.type === type} onChange={() => onType(type)} className="sr-only" />
                {t.types[type]}
              </label>
            ))}
          </div>
          {typeIssue && (
            <div className="mt-2">
              <Note id={`${prefix}-type-note`} blocked>
                {explain(typeIssue, q, rules)}
              </Note>
            </div>
          )}
          {!typeIssue && !offered.includes(q.type) && <p className="mt-2 text-pretty text-mute">{t.otherType}</p>}
        </fieldset>
        {preview}
      </div>
      {otherIssue && (
        <div className="mt-2">
          <Note blocked={!isDraft(otherIssue)}>{explain(otherIssue, q, rules)}</Note>
        </div>
      )}

      <Area
        id={`${prefix}-text`}
        name={`${prefix}-text`}
        rows={1}
        autoComplete="off"
        aria-label={t.text}
        placeholder={t.textHint}
        value={q.text}
        onChange={(e) => onChange({ ...q, text: e.target.value })}
        aria-invalid={textIssue ? true : undefined}
        aria-describedby={cn(textIssue && `${prefix}-text-note`, formula(q.text) && `${prefix}-text-math`) || undefined}
        className={cn(field, 'mt-6 leading-tight font-extrabold', big ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl')}
      />
      <Counter text={q.text} limit={limits.text} />
      <MathNote id={`${prefix}-text-math`} text={q.text} className="mt-2" />
      {textIssue && (
        <div className="mt-2">
          <Note id={`${prefix}-text-note`} blocked={!isDraft(textIssue)}>
            {explain(textIssue, q, rules)}
          </Note>
        </div>
      )}
      {picture}
      <RichHelp />

      <fieldset id={`${prefix}-options`} tabIndex={-1} className="mt-6 min-w-0" aria-describedby={[(correctIssue || lostCorrect) && `${prefix}-correct-note`, countIssue && `${prefix}-count-note`].filter(Boolean).join(' ') || undefined}>
        <legend className="sr-only">{t.options}</legend>
        {/* Said aloud only when it is news. */}
        <div role={lostCorrect ? 'alert' : undefined} id={`${prefix}-correct-note`}>
          {(correctIssue || lostCorrect) && (
            <Note blocked={correctIssue && !isDraft(correctIssue)}>{lostCorrect ? t.lostCorrect : explain(correctIssue!, q, rules)}</Note>
          )}
        </div>
        {countIssue && (
          <div className="mt-2">
            <Note id={`${prefix}-count-note`} blocked={!isDraft(countIssue)}>
              {explain(countIssue, q, rules)}
            </Note>
          </div>
        )}
        <ul className="mt-3 space-y-2.5">
          {q.options.map((option, i) => {
            const issue = find(['option_empty', 'option_too_long'], i + 1);
            const good = q.correct === i + 1;
            return (
              <li key={i} className={cn('rounded-xl bg-tile px-3', good && 'ring-4 ring-good')}>
                <div className="flex items-start gap-3">
                  <label className="flex min-h-14 cursor-pointer items-center gap-2.5 text-xl">
                    <input
                      type="radio"
                      id={`${prefix}-correct-${i + 1}`}
                      name={`${prefix}-correct`}
                      checked={good}
                      onChange={() => onChange({ ...q, correct: i + 1 })}
                      aria-label={t.optionCorrect(i)}
                      className="size-6 shrink-0 accent-good"
                    />
                    <Letter option={i} />
                  </label>
                  {input(i, option, issue)}
                  <div className="flex min-h-14 items-center">
                    {good && <span className="max-lg:hidden">{right}</span>}
                    {bin(i)}
                  </div>
                </div>
                {good && <p className="pb-3 pl-[4.875rem] lg:hidden">{right}</p>}
              </li>
            );
          })}
        </ul>
        {q.options.length < max ? (
          <HostButton onClick={add} className="mt-3 -ml-3 px-3! text-accent">
            <Plus aria-hidden className="size-5" /> {t.addOption}
          </HostButton>
        ) : (
          max > min && <p className="mt-4 text-mute">{t.fullQuestion(max)}</p>
        )}
      </fieldset>

      <label htmlFor={`${prefix}-explanation`} className="mt-8 block font-semibold">
        {t.explanation} <span className="font-normal text-mute">{t.explanationNote}</span>
      </label>
      <Area
        id={`${prefix}-explanation`}
        name={`${prefix}-explanation`}
        rows={2}
        autoComplete="off"
        placeholder={t.explanationHint}
        value={q.explanation}
        onChange={(e) => onChange({ ...q, explanation: e.target.value })}
        aria-invalid={explanationIssue ? true : undefined}
        aria-describedby={cn(explanationIssue && `${prefix}-explanation-note`, formula(q.explanation) && `${prefix}-explanation-math`) || undefined}
        className={cn(field, 'mt-2 max-h-96 bg-tile p-4 text-lg')}
      />
      <Counter text={q.explanation} limit={limits.explanation} />
      <MathNote id={`${prefix}-explanation-math`} text={q.explanation} className="mt-2" />
      {explanationIssue && (
        <div className="mt-2">
          <Note id={`${prefix}-explanation-note`} blocked>
            {explain(explanationIssue, q, rules)}
          </Note>
        </div>
      )}
      {settingIssue ? (
        <div id={`${prefix}-setting`} tabIndex={-1} className="mt-6">
          <Note blocked>{explain(settingIssue, q, rules)}</Note>
          <HostButton onClick={() => onRemoveSetting(settingIssue.setting ?? '')} className="-ml-3 px-3! text-accent">
            {t.settingRemove}
          </HostButton>
        </div>
      ) : (
        q.settings && <p className="mt-6 text-pretty text-mute">{t.ownSettings}</p>
      )}
    </div>
  );
}
