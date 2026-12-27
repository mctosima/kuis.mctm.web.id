import { Check, ChevronDown, ChevronLeft, CircleAlert, LoaderCircle, PencilLine, Play, RotateCcw, Search, TriangleAlert, Undo2, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { call, type Problem } from '../../api';
import { cn } from '../../shared';
import { id as words } from '../../strings';
import type { Definition, SettingProblem, SettingsPage, SettingsState } from '../../types';
import { type Answer, Autosave } from '../editor/autosave.ts';
import { later, LeaveDialog, link, Opening, Scene, useLeaving } from '../editor/parts';
import { Note } from '../editor/QuestionForm';
import { inTime, refusal } from '../editor/saving.ts';
import { Message, Trouble } from '../editor/Trouble';
import { useAutosave } from '../editor/useAutosave';
import { HostButton, listAddress, settingsAddress } from '../HostButton';
import { Confirm } from '../Modal';
import { Control, wide } from './controls';
import { settingsCopier } from './copy.ts';
import { PresetLine } from './Presets';
import { asLevels, applyPreset, change, current, describe, explain, isAbout, layout, notUsed, type Reported, same, stable, valueOf, type Values, without } from './values.ts';

const t = words.settings;
const path = (quiz: number | string) => `/api/quizzes/${encodeURIComponent(quiz)}/settings`;

/** The settings of one of the host's own quizzes, at /host?atur=12. */
export default function Settings({ quiz }: { quiz: string }) {
  const [loaded, setLoaded] = useState<SettingsPage | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const load = useCallback(() => {
    setProblem(null);
    call<SettingsPage>(path(quiz)).then(setLoaded, setProblem);
  }, [quiz]);
  useEffect(load, [load]);

  if (loaded) return <Board quiz={Number(quiz)} loaded={loaded} />;
  return <Opening problem={problem} failed={t.loadFailed} onRetry={load} />;
}

/** What the server said last, and about which values. */
type Known = Reported & Pick<SettingsState, 'advice' | 'ranges'>;

async function put(quiz: number, content: string, revision: string, closing: boolean, onState: (state: Known) => void): Promise<Answer> {
  const sent = JSON.parse(content) as Values;
  try {
    const state = await inTime<SettingsState>(path(quiz), 'PUT', { revision, values: sent }, closing);
    onState({ ...state, sent });
    return { kind: 'saved', revision: state.revision };
  } catch (p) {
    return refusal(p as Problem);
  }
}

function Board({ quiz: first, loaded }: { quiz: number; loaded: SettingsPage }) {
  const [quiz, setQuiz] = useState(first);
  const [page, setPage] = useState(loaded);
  const [values, setValues] = useState<Values>(loaded.values);
  const [known, setKnown] = useState<Known>({ ...loaded, sent: loaded.values });
  /** What was reset or removed last. A setting that is edited after that is no longer part of it. */
  const [undo, setUndo] = useState<{ name: string; before: Values; keys: string[]; host?: number } | null>(null);
  /** Somebody else may be at this browser now, so nothing on the page names a preset. */
  const [hidden, setHidden] = useState(false);
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<string | null>(null);
  const [told, setTold] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<'copy' | 'newest' | null>(null);
  const [failed, setFailed] = useState<{ way: 'copy' | 'newest'; problem: Problem } | null>(null);
  const [copy] = useState(() => settingsCopier(inTime));
  const box = useRef<HTMLDivElement>(null);

  const target = useRef(first); // saves go here
  const now = stable(values);
  const [auto] = useState(
    // At once: the page must not look saved, or be left, before it knows which values were not.
    () => new Autosave(now, loaded.revision, (sent, revision, closing) => put(target.current, sent, revision, closing, (state) => flushSync(() => setKnown(state)))),
  );
  const { dirty, saving, stop, failures, reason } = useAutosave(auto, now, false);
  const trouble = !dirty ? null : (stop ?? (failures > 0 ? (reason ?? 'offline') : null));

  const { settings } = page;
  const problems = current(known, values);
  const refused = [...new Set(problems.map((p) => p.setting))];
  const unsaved = dirty || refused.length > 0;
  const { leaving, stay, leaveNow, link: way } = useLeaving(auto, unsaved);
  // Values that were not stored are gone with the page, although nothing is left to send.
  useEffect(() => {
    if (!refused.length) return;
    const warn = (e: BeforeUnloadEvent) => auto.awake && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [refused.length, auto]);

  const { common, more: sections, above } = layout(page, query);
  const advanced = settings.filter((def) => !def.common).map((def) => def.key);
  const changed = settings.filter((def) => def.key in values).map((def) => def.key);
  const advice = known.advice.filter((a) => isAbout(known, values, a.setting));
  const inside = (keys: string[]) => keys.filter((key) => advanced.includes(key)).length;

  const edit = (def: Definition, value: unknown) => {
    setValues((all) => change(all, def, value));
    setUndo((last) => {
      const keys = last?.keys.filter((key) => key !== def.key) ?? [];
      return last && keys.length ? { ...last, keys, before: without(last.before, def.key) } : null;
    });
    setTold('');
  };
  /** keys: what goes back when the host changes their mind. host: whose preset it was. */
  const replace = (next: Values, name: string, keys: string[], host?: number) => {
    setUndo({ name, keys, host, before: Object.fromEntries(keys.filter((key) => key in values).map((key) => [key, values[key]])) });
    setValues(next);
    setTold('');
    auto.leave();
    later('undo');
  };
  const applying = (preset: Values, name: string) => {
    const next = applyPreset(values, settings, preset);
    replace(next, t.presets.applied(name), settings.map((def) => def.key).filter((key) => !same(next[key], values[key])), page.host);
  };
  const takeBack = () => {
    if (!undo) return;
    setValues((all) => ({ ...without(all, ...undo.keys), ...undo.before }));
    setUndo(null);
    if (undo.keys.length === 1) later(`s-${undo.keys[0]}`, 'title');
    else later('title');
  };

  /** Goes to a setting, also when it is folded away or not among the results. */
  const goTo = (key: string) => {
    if (advanced.includes(key)) {
      setMore(true);
      setQuery('');
    }
    setTimeout(() => {
      const row = document.getElementById(`row-${key}`);
      row?.scrollIntoView({ block: 'center' });
      (row?.querySelector<HTMLElement>('[aria-invalid=true]') ?? document.getElementById(`s-${key}`))?.focus({ preventScroll: true });
    }, 30);
  };

  const wayOut = async (which: 'copy' | 'newest', work: () => Promise<void>) => {
    if (busy) return;
    setBusy(which);
    setFailed(null);
    try {
      await work();
      setTimeout(() => box.current?.focus());
    } catch (problem) {
      setFailed({ way: which, problem: problem as Problem });
    }
    setBusy(null);
  };
  const saveAsNew = () =>
    wayOut('copy', async () => {
      const made = await copy(page.title, target.current, values);
      target.current = made.id;
      setQuiz(made.id);
      setPage(made.state);
      setKnown({ ...made.state, sent: made.state.values });
      history.replaceState(history.state, '', settingsAddress(made.id)); // a reload opens the new quiz
      auto.adopt(stable(made.state.values), made.state.revision); // what is not in it yet is sent next
      setTold([t.asNewDone(made.title), made.questions === 0 ? t.asNewEmpty : words.editor.oldKept].join(' '));
    });
  const openNewest = () =>
    wayOut('newest', async () => {
      const newest = await inTime<SettingsPage>(path(target.current));
      setPage(newest);
      setValues(newest.values);
      setKnown({ ...newest, sent: newest.values });
      setUndo(null);
      auto.adopt(stable(newest.values), newest.revision, stable(newest.values));
      setTold(words.editor.newestDone);
    });

  const pill = 'inline-flex items-center gap-2 rounded-full bg-tile px-3 py-1.5';
  const alarm = cn(pill, 'min-h-11 font-semibold text-bad');
  const status = trouble ? (
    <button type="button" onClick={() => (window.scrollTo(0, 0), box.current?.focus())} className={alarm}>
      <CircleAlert aria-hidden className="size-5 shrink-0" /> {words.editor.notSaved}
    </button>
  ) : !dirty && refused.length > 0 ? (
    <button type="button" onClick={() => goTo(refused[0])} className={alarm}>
      <CircleAlert aria-hidden className="size-5 shrink-0" /> {t.unsaved(refused.length)}
    </button>
  ) : (
    <p id="status" className={cn(pill, 'text-mute')}>
      {dirty ? <LoaderCircle aria-hidden className="size-5 shrink-0" /> : <Check aria-hidden className="size-5 shrink-0" />}
      {dirty ? words.editor.saving : words.editor.saved}
    </p>
  );

  const row = (def: Definition) => (
    <Row
      key={def.key}
      def={def}
      settings={settings}
      values={values}
      problems={problems.filter((p) => p.setting === def.key)}
      advice={advice.filter((a) => a.setting === def.key)}
      ranges={isAbout(known, values, def.key) ? known.ranges : null}
      rules={page}
      open={form === def.key}
      onOpen={(open) => setForm(open ? def.key : null)}
      onChange={(value) => edit(def, value)}
      onRemove={(value, name) => replace(change(values, def, value), name, [def.key])}
      onReset={() => replace(without(values, def.key), t.wasReset(def.label), [def.key])}
    />
  );
  const doubtful = inside([...new Set(advice.map((a) => a.setting))]);
  const list = 'divide-y divide-line rounded-2xl bg-tile px-4 md:px-5';
  const count = [inside(changed) > 0 && t.changed(inside(changed)), inside(refused) > 0 && t.unsaved(inside(refused)), doubtful > 0 && t.warnings(doubtful)].filter(Boolean).join(', ');

  return (
    <div data-editor className="relative isolate min-h-dvh overflow-clip bg-sky">
      <Scene />
      <header className="sky-ink sticky top-0 z-20 bg-sky pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-16 max-w-4xl items-center justify-between gap-3 px-4 md:px-6">
          <a {...way(listAddress)} className={cn(link, '-ml-1.5 hover:underline')}>
            <ChevronLeft aria-hidden className="size-6 shrink-0" /> {words.quizzes.title}
          </a>
          {status}
        </div>
      </header>

      <div ref={box} tabIndex={-1} className={cn('mx-auto max-w-[53rem] md:rounded-2xl', (trouble || told) && 'bg-tile px-4 py-4 md:px-6')}>
        {!trouble && told && <Message title={told} />}
        {trouble && (
          <Trouble
            kind={trouble}
            blocked={null}
            address={settingsAddress(quiz)}
            saving={saving}
            busy={busy}
            failed={failed}
            onFix={() => {}}
            onRetry={() => auto.retry()}
            onCopy={saveAsNew}
            onNewest={() => !busy && setAsking(true)}
            words={t.trouble}
          />
        )}
      </div>

      <main className="mx-auto max-w-4xl md:px-6">
        <div className="sky-ink px-4 pt-4 pb-5 md:px-0">
          <h1 id="title" tabIndex={-1} className="text-3xl leading-tight font-extrabold text-balance md:text-4xl">
            {t.title}
          </h1>
          <p className="mt-1 text-lg font-medium break-words">{page.title}</p>
          <p className="-mb-2 flex flex-wrap gap-x-5">
            <a {...way(`/host?edit=${quiz}`)} className={cn(link, 'hover:underline')}>
              <PencilLine aria-hidden className="mr-1 size-5 shrink-0" /> {words.quizzes.edit}
            </a>
            <a {...way(`/host?kuis=${quiz}`)} className={cn(link, 'hover:underline')}>
              <Play aria-hidden className="mr-1 size-5 shrink-0" /> {t.start}
            </a>
          </p>
        </div>

        {/* Leaving a field saves at once. */}
        <div onBlur={() => auto.leave()} className="border-ground bg-surface p-3 pb-6 max-md:rounded-t-3xl max-md:border-t-8 md:rounded-3xl md:border-8 md:p-6">
          <PresetLine host={page.host} settings={settings} values={values} refused={refused} address={settingsAddress(quiz)} hidden={hidden} onHidden={setHidden} onApply={applying} onShow={() => goTo(refused[0])} />
          <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-4 px-1">
            <p className="font-medium">{changed.length ? t.changed(changed.length) : t.allDefault}</p>
            {changed.length > 0 && (
              <HostButton onClick={() => replace({}, t.allReset, changed)} className="-mx-3 px-3! text-accent">
                <RotateCcw aria-hidden className="size-5" /> {t.reset}
              </HostButton>
            )}
          </div>
          <section aria-label={t.main} className="mt-2">
            <ul className={list}>{common.map(row)}</ul>
          </section>

          <h2 className="mt-5">
            <button
              type="button"
              id="more"
              aria-expanded={more}
              aria-controls="advanced"
              onClick={() => setMore(!more)}
              className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left hover:bg-bar md:px-5"
            >
              <span className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-xl font-bold">{t.advanced}</span>
                {count && <span className="font-medium text-accent">{count}</span>}
              </span>
              <ChevronDown aria-hidden className={cn('size-6 shrink-0', more && 'rotate-180')} />
            </button>
          </h2>
          <div id="advanced" hidden={!more}>
            <label htmlFor="search" className="mt-2 block px-1 font-semibold">
              {t.search}
            </label>
            <div className="relative mt-1.5">
              <Search aria-hidden className="pointer-events-none absolute top-3.5 left-3.5 size-5 text-mute" />
              <input
                id="search"
                type="search"
                autoComplete="off"
                placeholder={t.searchHint}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-h-12 w-full rounded-xl border-2 border-line bg-tile pr-3 pl-11 text-lg placeholder:text-mute placeholder:opacity-100"
              />
            </div>
            {above.length > 0 && (
              <p className="mt-2 flex flex-wrap items-center gap-x-3 px-1">
                {t.alsoAbove}
                {above.map((def) => (
                  <button key={def.key} type="button" onClick={() => goTo(def.key)} className="min-h-11 font-semibold text-accent hover:underline">
                    {def.label}
                  </button>
                ))}
              </p>
            )}
            <p role="status" className={cn('px-1', !sections.length && !above.length && 'mt-4 text-lg')}>
              {!sections.length && !above.length && t.nothing}
            </p>
            {sections.map((section) => (
              <section key={section.key} aria-labelledby={`group-${section.key}`} className="mt-6">
                <h3 id={`group-${section.key}`} className="mb-2 px-1 text-lg font-bold">
                  {section.label}
                </h3>
                <ul className={list}>{section.settings.map(row)}</ul>
              </section>
            ))}
          </div>
        </div>
        {/* The posts of the billboard. The undo notice ends in front of them. */}
        <div aria-hidden className={cn('flex justify-between px-[14%] max-md:bg-surface max-md:px-0', undo ? 'h-60' : 'h-44')}>
          <div className="w-6 bg-cactus max-md:hidden" />
          <div className="w-6 bg-cactus max-md:hidden" />
        </div>
      </main>

      {undo && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div data-undo className="night pointer-events-auto max-w-full items-center rounded-2xl bg-cactus py-1.5 pr-1.5 pl-5 shadow-xl ring-1 ring-line max-sm:pt-3 sm:flex sm:gap-1">
            <p role="status" className="min-w-0 pr-3.5 break-words">
              {undo.host !== undefined && (hidden || undo.host !== page.host) ? t.presets.appliedHidden : undo.name}
            </p>
            <div className="flex shrink-0 items-center justify-between gap-1 max-sm:-ml-3">
              <HostButton id="undo" onClick={takeBack} className="px-3! text-accent">
                <Undo2 aria-hidden className="size-5" /> {t.undo}
              </HostButton>
              <HostButton
                aria-label={words.editor.undoClose}
                onClick={() => {
                  setUndo(null);
                  later('title');
                }}
                className="size-11 shrink-0 px-0!"
              >
                <X aria-hidden className="size-5" />
              </HostButton>
            </div>
          </div>
        </div>
      )}

      {asking && <Confirm title={words.editor.newestTitle} body={words.editor.newestBody} action={words.editor.newestAction} onClose={() => setAsking(false)} onConfirm={openNewest} />}
      {leaving && trouble && <LeaveDialog onStay={stay} onLeave={leaveNow} />}
      {leaving && !dirty && refused.length > 0 && <LeaveDialog title={t.leaveTitle} body={t.leaveBody} onStay={() => (stay(), goTo(refused[0]))} onLeave={leaveNow} />}
    </div>
  );
}

interface RowProps {
  def: Definition;
  settings: Definition[];
  values: Values;
  problems: SettingProblem[];
  advice: SettingsState['advice'];
  ranges: SettingsState['ranges'] | null;
  rules: SettingsPage;
  open: boolean;
  onOpen: (open: boolean) => void;
  onChange: (value: unknown) => void;
  onRemove: (value: unknown, name: string) => void;
  onReset: () => void;
}

function Row({ def, settings, values, problems, advice, ranges, rules, open, onOpen, onChange, onRemove, onReset }: RowProps) {
  const id = `s-${def.key}`;
  const value = valueOf(def, values);
  const changed = def.key in values;
  const blocker = notUsed(def, settings, values);
  const idle = blocker !== null && problems.length === 0; // a value that is not saved must stay in sight
  const say = (problem: SettingProblem) => explain(problem, settings);
  const notes = [...new Set(problems.filter((p) => !p.level).map(say))];
  const label = (level?: number) => asLevels(value)[(level ?? 0) - 1]?.label ?? '';
  const never = advice.filter((a) => a.code === 'never_best').map((a) => label(a.level));
  const warnings = idle ? [] : [
    ...(never.length ? [t.neverBest(never)] : []),
    ...advice.flatMap((a) => (a.code === 'warn' && def.warn ? [def.warn.text] : a.code === 'guess_pays' ? [t.guessPays(label(a.level), a.options ?? 0)] : [])),
  ];
  const describedBy = [def.help && `${id}-help`, notes.length > 0 && `${id}-problem`, warnings.length > 0 && `${id}-warning`].filter(Boolean).join(' ') || undefined;
  const full = wide.includes(def.type);
  const help = def.help && (
    <p id={`${id}-help`} className="text-pretty text-mute">
      {def.help}
    </p>
  );
  return (
    <li id={`row-${def.key}`} data-setting={def.key} className="py-3.5">
      <div className={cn('gap-x-6 gap-y-2', full ? 'space-y-2' : def.type === 'bool' ? 'flex items-start justify-between' : 'grid sm:grid-cols-2 sm:items-start')}>
        <div className="min-w-0">
          <label htmlFor={idle ? undefined : id} className="flex min-h-11 items-center text-lg font-semibold text-pretty">
            {def.label}
          </label>
          {def.type !== 'bool' && help}
        </div>
        {!idle && (
          <Control
            def={def} value={value} id={id} describedBy={describedBy} problems={problems} say={say} onChange={onChange} onRemove={onRemove} ranges={ranges} rules={rules} open={open} onOpen={onOpen}
          />
        )}
      </div>
      {def.type === 'bool' && help}
      {idle && <p className="text-pretty text-mute">{t.notUsed(blocker.label, describe(blocker, valueOf(blocker, values)), blocker.type === 'bool')}</p>}
      {/* Always there, so that a new problem is read out. */}
      <div id={`${id}-problem`} role="status" className={cn(notes.length > 0 && 'mt-2 space-y-1')}>
        {notes.map((text) => (
          <Note key={text} blocked>
            {text}
          </Note>
        ))}
      </div>
      {warnings.length > 0 && (
        <div id={`${id}-warning`} className="mt-2 space-y-1.5">
          {warnings.map((text) => (
            <p key={text} data-warning className="flex items-start gap-2 text-base font-medium text-pretty text-accent">
              <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
              <span className="min-w-0">{text}</span>
            </p>
          ))}
        </div>
      )}
      {changed && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4">
          <p className="min-w-0 flex-1 basis-32 font-medium text-pretty break-words text-accent">{t.default(describe(def, def.default))}</p>
          <HostButton aria-label={t.resetLabel(def.label)} onClick={onReset} className="-mx-3 px-3! text-accent">
            <RotateCcw aria-hidden className="size-5" /> {t.resetOne}
          </HostButton>
        </div>
      )}
    </li>
  );
}
