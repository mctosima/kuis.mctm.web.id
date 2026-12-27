import { Check, ChevronRight, CircleAlert, Copy, Pencil, Wrench, X } from 'lucide-react';
import { type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { RichText } from '../../rich/RichText';
import { cn, Letter } from '../../shared';
import { id } from '../../strings';
import { HostButton } from '../HostButton';
import { Hidden } from '../hidden.ts';
import { Modal } from '../Modal';
import { later } from './parts';
import { type Answer, readAnswer } from './paste.ts';
import { Note, QuestionForm } from './QuestionForm';
import { changeType, isDraft, offered, type Question, removeOption, type Rules, summary } from './questions.ts';
import { damage, edit, isDamaged, isReady, issuesOf, type Item, join, repair, sort } from './review.ts';
import { MathNote } from './RichHelp';

const t = id.editor.paste;
/** How many questions of it were here already as they are, how many got its newer version, and how many have one but were changed by the teacher. */
type Read = Extract<Answer, { ok: true }> & { known: number; replaced: number; kept: number };

interface Props {
  /** While closed it keeps everything, so closing it by accident loses nothing. */
  open: boolean;
  rules: Rules;
  /** How many questions the quiz can still have. */
  room: number;
  onClose: () => void;
  /** waiting: how many the teacher wants too, but still has to fix. */
  onAdd: (questions: Question[], waiting: number) => void;
  /** What would be lost with the page. The page warns, because it also has the links that leave it. */
  onHold: (held: Held) => void;
}
export interface Held {
  /** Those that the teacher wants. */
  questions: number;
  /** Something was pasted that has not been read. */
  text: boolean;
}

/** Questions from any AI: copy the prompt, paste the answer, look at every question, and add the good ones. Nothing reaches the quiz before that. */
export function PasteWindow({ open, rules, room, onClose, onAdd, onHold }: Props) {
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  /** The text that the questions below came from. */
  const [source, setSource] = useState('');
  const [answer, setAnswer] = useState<Read | null>(null);
  const [failed, setFailed] = useState<keyof typeof t.failed | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [step, setStep] = useState<'paste' | 'review'>('paste');
  const [editing, setEditing] = useState<number | null>(null);
  const [said, setSaid] = useState('');
  const page = useRef<HTMLDivElement>(null);
  // Not even on the hidden page: a next teacher at this computer must find nothing. This teacher gets everything back.
  const shown = open && !useContext(Hidden);

  const count = items.filter((item) => item.use).length;
  const typed = text.trim() !== '' && text !== source;
  useEffect(() => onHold({ questions: count, text: typed }), [onHold, count, typed]);

  if (!shown) return null;

  const go = (to: typeof step, focus: string) => {
    setStep(to);
    setSaid('');
    later(focus);
    setTimeout(() => page.current?.scrollTo(0, 0));
  };
  const read = () => {
    if (items.length > 0 && (text === source || !text.trim())) return go('review', 'paste-review'); // back to what was already changed there
    const found = readAnswer(text, rules);
    if (!found.ok) {
      setFailed(found.reason);
      return later('paste-answer');
    }
    const { items: joined, ...news } = join(items, found, answer?.lost ?? []);
    setAnswer({ ...found, ...news });
    setSource(text);
    setItems(joined);
    setEditing(null);
    go('review', 'paste-review');
  };
  const change = (number: number, next: (item: Item) => Item) => setItems((all) => all.map((item) => (item.number === number ? next(item) : item)));

  const { ready, waiting, left, over } = sort(items, rules, room);
  const add = () => {
    if (!ready.length || over) return;
    onAdd(ready.map((item) => item.q), waiting.length);
    // What still has to be fixed stays here. The rest is done.
    setItems(waiting.map((item, i) => ({ ...item, number: i + 1 })));
    setAnswer(null);
    setText('');
    setSource('');
    setEditing(null);
    setSaid('');
    if (!waiting.length) setStep('paste');
  };

  const damaged = items.filter(isDamaged);
  const mend = (which: Item[]) => {
    setItems((all) => all.map((item) => (which.includes(item) ? { ...item, q: repair(item.q) } : item)));
    setSaid(t.repaired);
    later(which.length === 1 ? `paste-edit-${which[0].number}` : 'paste-review');
  };

  const summing = [
    over > 0 && t.over(room, over),
    waiting.length > 0 && t.waiting(waiting.length),
    left > 0 && t.leftOut(left),
    !ready.length && t.nothing,
  ].filter(Boolean).join(' ');

  return (
    <Modal full label={t.open} onClose={onClose}>
      <div data-paste className="flex h-full flex-col">
        <div className="bg-bar pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 pr-1 pl-4 md:pr-3 md:pl-6">
            <h2 className="py-3 text-xl font-bold text-balance">{t.open}</h2>
            <HostButton onClick={onClose} className="shrink-0 px-3! text-accent">
              <X aria-hidden className="size-5" /> {t.close}
            </HostButton>
          </div>
        </div>
        <p role="status" className="sr-only">
          {said}
        </p>
        <div ref={page} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {step === 'paste' ? (
            <div className="mx-auto max-w-5xl px-4 py-6 md:px-6 md:py-8">
              <p className="max-w-[65ch] text-lg text-pretty">{t.lead}</p>
              <div className="mt-8 grid gap-10 md:grid-cols-2">
                <Prompt topic={topic} onTopic={setTopic} rules={rules} room={room} />
                <section aria-labelledby="paste-title" className="min-w-0">
                  <h3 id="paste-title" className="text-lg font-bold">
                    {t.pasteTitle}
                  </h3>
                  {items.length > 0 && <p className="mt-2 text-pretty">{t.kept(items.length)}</p>}
                  <textarea
                    id="paste-answer"
                    name="paste-answer"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label={t.answer}
                    placeholder={t.answerHint}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      setFailed(null);
                    }}
                    aria-invalid={failed ? true : undefined}
                    aria-describedby={failed ? 'paste-failed' : undefined}
                    className="mt-3 block h-56 w-full resize-none rounded-xl bg-tile p-4 font-mono text-base placeholder:font-sans placeholder:text-mute placeholder:opacity-100 md:h-72"
                  />
                  <div role="alert" className={cn(failed && 'mt-3')}>
                    {failed && (
                      <Note id="paste-failed" blocked>
                        {t.failed[failed]}
                      </Note>
                    )}
                  </div>
                  <HostButton primary onClick={read} className="mt-4 max-md:w-full">
                    {t.read}
                  </HostButton>
                </section>
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl px-4 py-6 md:px-6 md:py-8">
              <h3 id="paste-review" tabIndex={-1} className="text-2xl font-bold">
                {t.reviewTitle}
              </h3>
              <p className="mt-1 text-lg text-pretty">{t.careful}</p>
              <div className="mt-4 space-y-3 empty:hidden">
                {answer?.cutOff && <Notice>{t.cutOff(answer.questions.length)}</Notice>}
                {answer && answer.lost.length > 0 && (
                  <Notice>
                    {answer.lost.length > 5 ? t.lostMany(answer.lost.length) : t.lost(answer.lost.map((one) => one.number))}
                    <code className="mt-1 block font-mono text-sm font-normal break-all text-ink">{answer.lost[0].source}…</code>
                  </Notice>
                )}
                {answer && (answer.cutOff || answer.lost.length > 0) && <p className="font-medium text-pretty">{t.nextAnswer}</p>}
                {answer && answer.known + answer.replaced + answer.kept > 0 && <Notice>{t.repeated(answer.known, answer.replaced, answer.kept)}</Notice>}
                {answer?.examples && <Notice>{t.examplesLeft(answer.examples)}</Notice>}
                {answer && answer.more > 0 && <Notice>{t.more(answer.more, rules.limits.questions)}</Notice>}
                {items.some((item) => item.use && item.fromZero) && <Notice>{t.fromZero}</Notice>}
                {damaged.length > 1 && (
                  <Notice>
                    {t.damagedMany(damaged.length)}
                    <HostButton onClick={() => mend(damaged)} className="-ml-3 flex px-3! text-accent">
                      <Wrench aria-hidden className="size-5" /> {t.repairAll(damaged.length)}
                    </HostButton>
                  </Notice>
                )}
              </div>
              <ul className="mt-6 space-y-4">
                {items.map((item) => (
                  <Card
                    key={item.number}
                    item={item}
                    rules={rules}
                    editing={editing === item.number}
                    onEdit={(on) => {
                      setEditing(on ? item.number : null);
                      later(on ? 'paste-text' : `paste-edit-${item.number}`);
                    }}
                    onChange={(next) => change(item.number, next)}
                    onRepair={() => mend([item])}
                  />
                ))}
              </ul>
            </div>
          )}
        </div>
        {step === 'review' && (
          <div className="bg-bar pb-[env(safe-area-inset-bottom)]">
            <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-end gap-x-3 gap-y-2 px-4 py-3 md:px-6">
              <p id="paste-sum" role="status" className={cn('min-w-0 flex-auto text-pretty empty:hidden max-md:basis-full', over > 0 && 'font-semibold text-bad')}>
                {summing}
              </p>
              <HostButton onClick={() => go('paste', 'paste-answer')} className="hover:bg-surface!">
                {t.back}
              </HostButton>
              <HostButton primary id="paste-add" aria-disabled={!ready.length || over > 0} aria-describedby={summing ? 'paste-sum' : undefined} onClick={add} className="max-md:flex-1">
                {t.add(ready.length)}
              </HostButton>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-tile p-4 font-medium">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-accent" />
      <div className="min-w-0 text-pretty">{children}</div>
    </div>
  );
}

function Prompt({ topic, onTopic, rules, room }: { topic: string; onTopic: (topic: string) => void; rules: Rules; room: number }) {
  const [shown, setShown] = useState(false);
  /** The prompt that was copied: after a change it is another one. */
  const [copied, setCopied] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const { limits, types } = rules;
  const prompt = useMemo(
    () => t.write({ topic: topic.trim(), types: offered.filter((name) => types[name]).map((name) => ({ name, ...types[name] })), limits, room }),
    [topic, types, limits, room],
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt); // missing on an address without https
      setCopied(prompt);
      setRefused(false);
    } catch {
      setCopied(null);
      setRefused(true);
      setShown(true);
      setTimeout(() => {
        area.current?.focus();
        area.current?.select();
      });
    }
  };
  return (
    <section aria-labelledby="paste-copy" className="min-w-0">
      <h3 id="paste-copy" className="text-lg font-bold">
        {t.copyTitle}
      </h3>
      <label htmlFor="paste-topic" className="mt-3 block font-semibold">
        {t.topic} <span className="font-normal text-mute">{t.topicNote}</span>
      </label>
      <textarea
        id="paste-topic"
        name="paste-topic"
        rows={2}
        autoComplete="off"
        placeholder={t.topicHint}
        value={topic}
        onChange={(e) => onTopic(e.target.value)}
        className="mt-2 block w-full resize-none rounded-xl bg-tile p-4 text-lg placeholder:text-mute placeholder:opacity-100"
      />
      <HostButton primary id="paste-copy-button" onClick={copy} className="mt-4 max-md:w-full">
        <Copy aria-hidden className="size-5" /> {t.copy}
      </HostButton>
      <div role="status">
        {refused ? (
          <div className="mt-3">
            <Note>{t.copyRefused}</Note>
          </div>
        ) : (
          copied === prompt && (
            <p className="mt-3 flex items-start gap-2 font-medium text-pretty">
              <Check aria-hidden className="mt-0.5 size-5 shrink-0" /> {t.copied}
            </p>
          )
        )}
      </div>
      <details open={shown} onToggle={(e) => setShown(e.currentTarget.open)} className="group mt-2">
        <summary className="-ml-1 inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg pr-2 font-medium text-accent hover:underline [&::-webkit-details-marker]:hidden">
          <ChevronRight aria-hidden className="size-5 shrink-0 group-open:rotate-90" /> {t.show}
        </summary>
        <textarea ref={area} readOnly aria-label={t.prompt} value={prompt} className="mt-1 block h-56 w-full resize-none rounded-xl bg-tile p-4 font-mono text-sm" />
      </details>
    </section>
  );
}

interface CardProps {
  item: Item;
  rules: Rules;
  editing: boolean;
  onEdit: (on: boolean) => void;
  onChange: (next: (item: Item) => Item) => void;
  onRepair: () => void;
}

/** One question as the teacher needs it to judge it, or the form of the editor to change it. */
function Card({ item, rules, editing, onEdit, onChange, onRepair }: CardProps) {
  const { number, q, use } = item;
  const issues = issuesOf(item, rules);
  const wrong = summary(issues);
  const hurt = isDamaged(item);
  const ready = isReady(item, rules);
  const key = `paste-${number}`;
  /** Not while the lost backslashes are the reason. */
  const note = (id: string, text: string, className?: string) => !hurt && <MathNote id={id} text={text} className={className} />;
  return (
    <li data-question={number} className={cn('rounded-2xl bg-tile p-4 md:p-5', use && !ready && 'ring-2 ring-accent')}>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-lg font-bold tabular-nums">
          <input type="checkbox" checked={use} onChange={(e) => onChange((old) => ({ ...old, use: e.target.checked }))} className="size-6 shrink-0 accent-accent" />
          {t.use(number)}
        </label>
        <p className="text-mute">{use ? offered.includes(q.type) && id.editor.types[q.type] : t.left}</p>
      </div>
      {use && (hurt || wrong || item.cut || item.guessed) && (
        <div className="mt-1 mb-3 space-y-2">
          {item.cut && <Note>{t.cut}</Note>}
          {wrong && <Note blocked={issues.some((i) => !isDraft(i))}>{wrong.text}</Note>}
          {item.guessed && (
            <div>
              <Note>{t.guessed}</Note>
              <HostButton
                aria-label={t.about(t.checked, number)}
                onClick={() => {
                  onChange((old) => ({ ...old, guessed: false }));
                  later(`paste-edit-${number}`, 'paste-review');
                }}
                className="-ml-3 px-3! text-accent"
              >
                <Check aria-hidden className="size-5" /> {t.checked}
              </HostButton>
            </div>
          )}
          {hurt && (
            <div>
              <Note>{t.damaged(damage(q))}</Note>
              <div className="-ml-3 flex flex-wrap">
                <HostButton onClick={onRepair} aria-label={t.about(t.repair, number)} className="px-3! text-accent">
                  <Wrench aria-hidden className="size-5" /> {t.repair}
                </HostButton>
                <HostButton
                  aria-label={t.about(t.fine, number)}
                  onClick={() => {
                    onChange((old) => ({ ...old, fine: true }));
                    later(`paste-edit-${number}`);
                  }}
                  className="px-3!"
                >
                  {t.fine}
                </HostButton>
              </div>
            </div>
          )}
        </div>
      )}
      {editing ? (
        <div className="-mx-4 bg-surface p-3 pt-1 md:mx-0 md:rounded-xl md:p-5 md:pt-2">
          <QuestionForm
            alone
            prefix="paste"
            question={q}
            rules={rules}
            problems={issues}
            index={0}
            total={1}
            quiet={false}
            lostCorrect={item.lostCorrect === true && q.correct === 0}
            onChange={(next) => onChange((old) => edit(old, next))}
            onType={(type) =>
              onChange((old) => {
                const next = changeType({ key: number, q: old.q, other: old.other }, type, rules);
                return { ...old, q: next.q, other: next.other, lostCorrect: false, guessed: false };
              })
            }
            onRemoveOption={(i) => {
              onChange((old) => ({ ...old, q: removeOption(old.q, i), lostCorrect: old.q.correct === i + 1 || old.lostCorrect, guessed: false }));
              later('paste-options');
            }}
            onRemoveSetting={() => {}}
            onMove={() => {}}
            onDelete={() => {}}
          />
          <HostButton onClick={() => onEdit(false)} className="mt-4 bg-bar">
            <Check aria-hidden className="size-5" /> {t.done}
          </HostButton>
        </div>
      ) : (
        <div className={cn(!use && 'text-mute')}>
          <p className={cn('text-lg font-semibold break-words whitespace-pre-line', !q.text.trim() && 'text-mute')}>{q.text.trim() ? <RichText text={q.text.trim()} /> : id.editor.noText}</p>
          {note(`${key}-math`, q.text, 'mt-2')}
          <ul className="mt-3 space-y-1.5">
            {q.options.map((option, i) => {
              const good = q.correct === i + 1;
              return (
                <li key={i} className={cn('flex items-start gap-3 rounded-lg px-2 py-1.5', good && 'ring-2 ring-good')}>
                  <Letter option={i} />
                  <div className="min-w-0 flex-1 break-words">
                    {option.trim() ? <RichText text={option} /> : <span className="text-mute">{id.editor.preview.option(i)}</span>}
                    {note(`${key}-math-${i}`, option)}
                    {good && (
                      <p className="mt-1 flex items-center gap-1.5 font-semibold text-good">
                        <Check aria-hidden strokeWidth={3} className="size-5 shrink-0" /> {t.isCorrect}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {q.explanation.trim() && (
            <div className="mt-3 break-words text-pretty">
              <span className="font-semibold">{t.explanation}</span> <RichText text={q.explanation.trim()} />
              {note(`${key}-math-explanation`, q.explanation, 'mt-1')}
            </div>
          )}
          {use && !hurt && (
            <HostButton id={`paste-edit-${number}`} aria-label={t.about(wrong ? t.fix : t.edit, number)} onClick={() => onEdit(true)} className="mt-2 -ml-3 px-3! text-accent">
              <Pencil aria-hidden className="size-5" /> {wrong ? t.fix : t.edit}
            </HostButton>
          )}
        </div>
      )}
    </li>
  );
}
