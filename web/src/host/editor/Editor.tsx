import { Check, ChevronLeft, ChevronRight, CircleAlert, LoaderCircle, Plus, Smartphone, Undo2, X } from 'lucide-react';
import { type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { call, offlineText, type Problem } from '../../api';
import { Desert } from '../../Desert';
import { cn } from '../../shared';
import { id } from '../../strings';
import type { QuizContent } from '../../types';
import { HostButton, listAddress } from '../HostButton';
import { Hidden } from '../Login';
import { Confirm, Modal } from '../Modal';
import { type Answer, Autosave } from './autosave.ts';
import { copier, isContent, isLost } from './copy.ts';
import { PreviewColumn, PreviewDialog } from './PhonePreview';
import { QuestionForm } from './QuestionForm';
import { QuestionList } from './QuestionList';
import { changeType, content, emptyQuestion, type Entry, inQuestion, isDraft, move, phoneRules, problems, type Question, removeOption, removeSetting, report, restoreOption, type Rules } from './questions.ts';
import { Message, Trouble } from './Trouble';
import { useAutosave } from './useAutosave';

const t = id.editor;

const address = (quiz: number | string) => `/host?edit=${encodeURIComponent(quiz)}`;
const path = (quiz: number | string) => `/api/quizzes/${encodeURIComponent(quiz)}/questions`;

let lastKey = 0;
/** Every field that the server sends stays in the question, because it all goes back in a save. */
const entries = ({ questions, issues }: QuizContent): Entry[] =>
  (questions as Question[]).map((sent, i) => {
    const q = { ...sent, options: sent.options ?? [] };
    return { key: ++lastKey, q, reported: { q, issues: inQuestion(issues, i + 1) } };
  });

/** Trying again helps only after the host has done something. */
const refusedHost = ['quiz_changed', 'quiz_not_found', 'login_required', 'not_host', 'not_teacher'];

/** A browser lets only small requests outlive their page: 64 KB together. */
const outlives = (body: string) => new Blob([body]).size < 60_000;

/** A dead connection must not look like a slow server forever. */
const inTime = <T,>(path: string, method?: 'GET' | 'POST' | 'PUT', body?: object, keepalive?: boolean) =>
  call<T>(path, method, body, { keepalive, signal: AbortSignal.timeout(30_000) });

async function put(quiz: number, sent: string, revision: string, closing: boolean, onIssues: (problem: Problem) => void): Promise<Answer> {
  try {
    const answer = await inTime<{ revision: string }>(path(quiz), 'PUT', { revision, questions: JSON.parse(sent) }, closing && outlives(sent));
    return { kind: 'saved', revision: answer.revision };
  } catch (p) {
    const problem = p as Problem;
    if (problem.kind === 'questions_invalid') onIssues(problem);
    if (isContent(problem)) return { kind: 'refused', reason: problem.kind, edit: true };
    if (refusedHost.includes(problem.kind)) return { kind: 'refused', reason: problem.kind };
    return { kind: 'lost', reason: isLost(problem) ? problem.kind : 'failed' };
  }
}

/** Focuses the first of these that is on the page, once React has drawn it. */
const later = (...ids: string[]) =>
  setTimeout(() => {
    const found = ids.map((one) => document.getElementById(one)).find((e) => e?.checkVisibility());
    found?.focus({ preventScroll: found.id === 'undo' });
  });

/** The question editor of one of the host's own quizzes, at /host?edit=12. */
export default function Editor({ quiz }: { quiz: string }) {
  const [loaded, setLoaded] = useState<QuizContent | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const load = useCallback(() => {
    setProblem(null);
    call<QuizContent>(path(quiz)).then(setLoaded, setProblem);
  }, [quiz]);
  useEffect(load, [load]);

  if (loaded) return <Board quiz={Number(quiz)} loaded={loaded} />;
  const titles: Partial<Record<Problem['kind'], string>> = {
    quiz_not_found: id.quizzes.missing, login_required: id.login.ended, not_host: id.login.notHost, not_teacher: id.host.notTeacher, failed: t.loadFailed,
  };
  const again = problem?.kind === 'login_required' || problem?.kind === 'not_host';
  return (
    <div className="relative isolate min-h-dvh bg-sky">
      <Scene />
      <header className="sky-ink mx-auto flex min-h-16 max-w-[90rem] items-center px-4 md:px-6">
        <a href={listAddress} className={cn(link, '-ml-1.5 hover:underline')}>
          <ChevronLeft aria-hidden className="size-6 shrink-0" /> {t.back}
        </a>
      </header>
      <main className="sky-ink mx-auto max-w-[90rem] px-4 pt-10 pb-60 md:px-6 md:pt-20">
        {problem ? (
          <>
            <h1 role="alert" className="max-w-[26ch] text-4xl font-bold text-balance">
              {titles[problem.kind] ?? offlineText}
            </h1>
            {problem.kind !== 'quiz_not_found' && problem.kind !== 'not_teacher' && (
              <HostButton primary onClick={again ? () => location.reload() : load} className="mt-8 min-h-14 px-8 text-xl">
                {again ? id.login.again : id.host.retry}
              </HostButton>
            )}
          </>
        ) : (
          <p role="status" className="text-xl">
            {id.loading}
          </p>
        )}
      </main>
    </div>
  );
}

const link = 'inline-flex min-h-11 items-center gap-1 rounded-lg pr-2 text-lg font-semibold whitespace-nowrap text-accent';

/** Beside the board it stays in view. On a phone it ends the page, so that no text comes to stand in front of a cactus. list: only bits of the cacti would show between its boards. */
const Scene = ({ list }: { list?: boolean }) => (
  <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-72 overflow-hidden md:fixed md:inset-0 md:h-auto flat:hidden">
    <Desert sun={420} className={cn('absolute inset-x-0 bottom-0 h-36 w-full md:h-[30vh]', list && 'md:[&_.stroke-cactus]:hidden')} />
  </div>
);

type Removed = { kind: 'question'; name: string; entry: Entry; index: number } | { kind: 'option'; name: string; key: number; index: number; text: string; correct: boolean };

/** On a phone, the question that is open is remembered in the browser history, so the back button returns to the list. */
const inHistory = (): number | undefined => history.state?.soal;
const onPhone = () => matchMedia('(width < 48rem)').matches;

function Board({ quiz: first, loaded }: { quiz: number; loaded: QuizContent }) {
  const [quiz, setQuiz] = useState(first);
  const [title, setTitle] = useState(loaded.title);
  const [rules, setRules] = useState<Rules>(loaded);
  const [list, setList] = useState(() => entries(loaded));
  const [open, setOpen] = useState<number | null>(() => (list[inHistory() ?? 0] ?? list[0])?.key ?? null);
  /** On a phone the list and the question are two screens. */
  const [inside, setInside] = useState(() => list.length > 0 && inHistory() !== undefined);
  const [removed, setRemoved] = useState<Removed[]>([]);
  const [told, setTold] = useState('');
  const [said, setSaid] = useState('');
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState<'copy' | 'newest' | null>(null);
  const [failed, setFailed] = useState<{ way: 'copy' | 'newest'; problem: Problem } | null>(null);
  const [copy] = useState(() => copier(inTime));
  const box = useRef<HTMLDivElement>(null);

  const index = list.findIndex((e) => e.key === open);
  const entry = list[index];
  const wrong = list.map((e) => problems(e, rules));
  const missing = wrong.filter((issues, i) => !list[i].fresh && issues.length > 0).length;
  const blockedAt = wrong.findIndex((issues) => issues.some((i) => !isDraft(i)));
  const blocked = blockedAt < 0 ? null : { number: blockedAt + 1, long: wrong[blockedAt].filter((i) => !isDraft(i)).every((i) => i.code.endsWith('_too_long')) };

  const target = useRef(first); // saves go here
  const now = content(list);
  const [auto] = useState(
    () => new Autosave(now, loaded.revision, (sent, revision, closing) => put(target.current, sent, revision, closing, ({ issues }) => setList((all) => report(all, sent, issues ?? [])))),
  );
  const { dirty, saving, stop, failures, reason } = useAutosave(auto, now, blocked !== null);
  const trouble = !dirty ? null : stop && refusedHost.includes(stop) ? stop : blocked ? 'blocked' : (stop ?? (failures > 0 ? (reason ?? 'offline') : null));

  const settle = () => setList((all) => (all.some((e) => e.fresh) ? all.map((e) => ({ ...e, fresh: false })) : all));

  useEffect(() => {
    const back = () => {
      history.replaceState(history.state, '', address(target.current)); // it can have become another quiz
      setLooking(false); // its question can go out of view
      const at = inHistory();
      if (at !== undefined && list.length > 0) {
        setOpen((list[at] ?? list[0]).key);
        setInside(true);
        return;
      }
      settle();
      auto.leave();
      setInside(false);
      if (inside && open !== null) later(`row-${open}`);
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  });
  // After a reload the same question is open.
  useEffect(() => {
    if (inside && index >= 0 && inHistory() !== undefined && inHistory() !== index) history.replaceState({ soal: index }, '');
  }, [inside, index]);

  const leaveNow = useCallback(() => {
    auto.sleep(false); // also when the host leaves the last change behind
    location.assign(listAddress);
  }, [auto]);
  // The last change is saved before the page is left.
  useEffect(() => {
    if (leaving && !dirty) leaveNow();
  }, [leaving, dirty, leaveNow]);
  // The browser's back button can show this page exactly as it was left.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setLeaving(false);
      auto.wake();
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [auto]);

  // The same account is logged in again, so what stopped a save meanwhile is solved.
  const hidden = useContext(Hidden);
  useEffect(() => {
    const { failures, stop } = auto.status;
    if (!hidden && (failures > 0 || stop === 'login_required' || stop === 'not_host')) auto.retry();
  }, [hidden, auto]);

  const show = (key: number) => {
    setList((all) => all.map((e) => (e.fresh && e.key !== key ? { ...e, fresh: false } : e)));
    setOpen(key);
    auto.leave();
    if (onPhone()) {
      if (!inside) history.pushState({ soal: Math.max(0, list.findIndex((e) => e.key === key)) }, '');
      later('q-title');
    }
    setInside(true);
    setTimeout(() => window.scrollTo(0, 0));
  };
  const toList = () => {
    if (inHistory() !== undefined) return history.back(); // goes on in popstate
    settle();
    auto.leave();
    setInside(false);
    if (open !== null) later(`row-${open}`);
  };
  const change = (key: number, next: (e: Entry) => Entry) => {
    setList((all) => all.map((e) => (e.key === key ? next(e) : e)));
    setTold('');
  };
  const add = () => {
    if (list.length >= rules.limits.questions) return;
    const key = ++lastKey;
    setList((all) => [...all, { key, q: emptyQuestion(rules), fresh: true }]);
    show(key);
    later('q-text');
  };
  const reorder = (from: number, to: number) => {
    setList((all) => move(all, from, to));
    setTold('');
    setSaid(t.moved(from + 1, to + 1, list.length));
  };

  const removeQuestion = () => {
    const next = list[index + 1] ?? list[index - 1];
    setRemoved((all) => [...all, { kind: 'question', entry, index, name: t.questionDeleted(index + 1, t.quote(entry.q.text)) }]);
    setList((all) => all.filter((e) => e.key !== entry.key));
    setTold('');
    setOpen(next?.key ?? null);
    if (!next && inside) toList();
    later('undo');
  };
  const dropOption = (i: number) => {
    const text = entry.q.options[i];
    setRemoved((all) => [...all, { kind: 'option', key: entry.key, index: i, text, correct: entry.q.correct === i + 1, name: t.optionDeleted(t.quote(text)) }]);
    change(entry.key, (e) => ({ ...e, q: removeOption(e.q, i) }));
    later('undo');
  };
  const last = removed.at(-1);
  const home = last?.kind === 'option' ? list.find((e) => e.key === last.key) : undefined;
  const full = !last ? null
    : last.kind === 'question' ? (list.length >= rules.limits.questions ? t.undoFullQuestions : null)
    : !home || home.q.options.length >= (rules.types[home.q.type]?.max ?? Infinity) ? t.undoFullOptions
    : null;
  const undo = () => {
    if (!last || full) return;
    if (last.kind === 'question') {
      setList((all) => all.toSpliced(last.index, 0, { ...last.entry, fresh: false }));
      show(last.entry.key);
    } else {
      change(last.key, (e) => ({ ...e, q: restoreOption(e.q, last.index, last.text, last.correct) }));
      if (last.key !== open) show(last.key);
    }
    setRemoved((all) => all.slice(0, -1));
    setSaid(t.undone);
    later(last.kind === 'question' ? 'q-title' : 'q-options');
  };
  const lostCorrect = entry !== undefined && entry.q.correct === 0 && removed.some((r) => r.kind === 'option' && r.key === entry.key && r.correct);

  /** Opens a question at the first field that needs attention. */
  const goTo = (at: number) => {
    show(list[at].key);
    const issue = wrong[at].find((i) => !isDraft(i)) ?? wrong[at][0];
    const places: Record<string, string> = {
      explanation_too_long: 'q-explanation', correct_missing: 'q-options', correct_invalid: 'q-options', options_too_few: 'q-options', options_too_many: 'q-options',
      type_unknown: 'q-type', setting_invalid: 'q-setting',
    };
    const place = issue?.option ? `q-option-${issue.option}` : (places[issue?.code ?? ''] ?? 'q-text');
    setTimeout(() => {
      document.getElementById(place)?.scrollIntoView({ block: 'center' });
      document.getElementById(place)?.focus({ preventScroll: true });
    }, 30);
  };

  const wayOut = async (way: 'copy' | 'newest', work: () => Promise<void>) => {
    if (busy) return;
    setBusy(way);
    setFailed(null);
    try {
      await work();
      setTimeout(() => box.current?.focus());
    } catch (problem) {
      setFailed({ way, problem: problem as Problem });
    }
    setBusy(null);
  };
  const saveAsNew = () =>
    wayOut('copy', async () => {
      const made = await copy(title, now);
      target.current = made.id;
      setQuiz(made.id);
      setTitle(made.title);
      setRules((old) => ({ ...old, phone: made.phone }));
      history.replaceState(history.state, '', address(made.id)); // a reload opens the new quiz
      auto.adopt(made.content, made.revision); // what was typed in the meantime is saved next
      setTold(stop === 'quiz_changed' ? `${t.asNewDone(made.title)} ${t.oldKept}` : t.asNewDone(made.title));
    });
  const openNewest = () =>
    wayOut('newest', async () => {
      const newest = await inTime<QuizContent>(path(target.current));
      const next = entries(newest);
      setRules(newest);
      setTitle(newest.title);
      setList(next);
      setOpen(next[0]?.key ?? null);
      setRemoved([]);
      auto.adopt(content(next), newest.revision, content(next));
      setTold(t.newestDone);
      if (!next.length && inside) toList();
    });

  const preview = entry && { question: entry.q, index, total: list.length, phone: phoneRules(entry.q, wrong[index], rules) };

  const pill = 'rounded-full bg-tile px-3 py-1.5';
  const status = trouble ? (
    <button type="button" onClick={() => (window.scrollTo(0, 0), box.current?.focus())} className={cn('inline-flex min-h-11 items-center gap-2 font-semibold text-bad', pill)}>
      <CircleAlert aria-hidden className="size-5 shrink-0" /> {t.notSaved}
    </button>
  ) : list.length === 0 && !dirty ? null : (
    <p id="status" className={cn('inline-flex items-center gap-2 text-mute', pill)}>
      {dirty ? <LoaderCircle aria-hidden className="size-5 shrink-0" /> : <Check aria-hidden className="size-5 shrink-0" />}
      {dirty ? t.saving : t.saved}
    </p>
  );
  const addButton =
    list.length < rules.limits.questions ? (
      <HostButton primary onClick={add} className="w-full">
        <Plus aria-hidden className="size-5" /> {t.add}
      </HostButton>
    ) : (
      <p className="py-2 text-mute">{t.fullQuiz(rules.limits.questions)}</p>
    );

  const notice = last && (
    <Undo beside={list.length > 0} name={last.name} full={full} onUndo={undo}>
      <HostButton
        aria-label={t.undoClose}
        onClick={() => {
          setRemoved([]);
          later('q-title', `row-${open}`, 'first');
        }}
        className="size-11 shrink-0 px-0!"
      >
        <X aria-hidden className="size-5" />
      </HostButton>
    </Undo>
  );

  return (
    // Clipped, or the post of the signpost would make the page longer than its sky.
    <div data-editor data-scroll className="relative isolate min-h-dvh overflow-clip bg-sky">
      <Scene list={list.length > 0} />
      <header className="sky-ink sticky top-0 z-20 bg-sky pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex min-h-16 max-w-[90rem] items-center justify-between gap-3 px-4 md:px-6">
          {inside && (
            <button type="button" onClick={toList} className={cn(link, '-ml-1.5 md:hidden')}>
              <ChevronLeft aria-hidden className="size-6 shrink-0" /> {t.allQuestions}
            </button>
          )}
          <a
            href={listAddress}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return; // opens beside this page
              e.preventDefault();
              if (!dirty) return leaveNow();
              setLeaving(true);
              auto.hurry(false);
            }}
            className={cn(link, '-ml-1.5 hover:underline', inside && 'max-md:hidden')}
          >
            <ChevronLeft aria-hidden className="size-6 shrink-0" /> {t.back}
          </a>
          {status}
        </div>
      </header>

      <p role="status" className="sr-only">
        {said}
      </p>
      <div ref={box} tabIndex={-1} className={cn('md:mx-6 md:rounded-2xl min-[90rem]:mx-auto min-[90rem]:max-w-[87rem]', (trouble || told) && 'bg-tile px-4 py-4 md:px-6')}>
        {!trouble && told && <Message title={told} />}
        {trouble && (
          <Trouble
            kind={trouble}
            blocked={blocked}
            address={address(quiz)}
            saving={saving}
            busy={busy}
            failed={failed}
            onFix={() => goTo(blockedAt)}
            onRetry={() => auto.retry()}
            onCopy={saveAsNew}
            onNewest={() => !busy && setAsking(true)}
          />
        )}
      </div>

      {list.length === 0 ? (
        <main className="sky-ink mx-auto max-w-[90rem] px-4 pt-10 pb-60 md:px-6 md:pt-20">
          <h1 className="max-w-[20ch] text-4xl font-bold break-words text-balance md:text-5xl">{title}</h1>
          <p className="mt-4 max-w-[40ch] text-xl text-pretty">{t.empty}</p>
          <HostButton primary id="first" onClick={add} className="mt-8 min-h-14 px-8 text-xl">
            {t.writeFirst}
          </HostButton>
          {notice}
        </main>
      ) : (
        <main className="mx-auto max-w-[90rem] md:grid md:grid-cols-[16rem_minmax(0,1fr)] md:items-start md:gap-6 md:px-6 md:pt-6 lg:gap-8 xl:grid-cols-[16rem_minmax(0,1fr)_auto] xl:gap-6 min-[90rem]:grid-cols-[19rem_minmax(0,1fr)_auto] min-[90rem]:gap-8">
          <nav
            aria-label={t.list}
            className={cn('relative flex flex-col max-md:px-4 max-md:pb-60 md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)]', inside && 'max-md:hidden')}
          >
            <div className="sky-ink pt-4 pb-4 md:pt-0">
              <h1 className="text-3xl leading-tight font-extrabold break-words text-balance">{title}</h1>
              <p className="mt-1 font-medium text-pretty">
                {id.host.questions(list.length)}
                {missing > 0 && t.cannotPlay(missing)}
              </p>
            </div>
            {/* The post of the signpost. */}
            <div aria-hidden className="relative -z-10 max-md:hidden">
              <div className="absolute -top-2 left-32 h-[200vh] w-4 bg-cactus" />
            </div>
            <div data-scroll className="min-h-0 overscroll-contain md:-mx-1 md:overflow-y-auto md:px-1 md:py-1">
              <QuestionList list={list} rules={rules} open={open} onOpen={show} onMove={reorder} />
            </div>
            <div className="night pt-3">{addButton}</div>
          </nav>

          {entry && (
            <div className={cn('min-w-0 md:col-start-2 md:row-start-1', !inside && 'max-md:hidden')}>
              <section aria-labelledby="q-title" className={cn('border-ground bg-surface px-4 max-md:min-h-[85dvh] max-md:rounded-t-3xl max-md:border-t-8 max-md:pt-4 md:rounded-3xl md:border-8 md:p-6 lg:p-8', last ? 'pb-60' : 'pb-32')}>
                <div onBlur={() => auto.leave()}>
                  <QuestionForm
                    key={entry.key}
                    question={entry.q}
                    rules={rules}
                    problems={wrong[index]}
                    index={index}
                    total={list.length}
                    quiet={entry.fresh === true}
                    lostCorrect={lostCorrect}
                    preview={
                      <HostButton id="q-preview" onClick={() => setLooking(true)} className="-mx-3 min-h-13 px-3! text-accent xl:hidden">
                        <Smartphone aria-hidden className="size-5" /> {t.preview.open}
                      </HostButton>
                    }
                    onChange={(q) => change(entry.key, (e) => ({ ...e, q }))}
                    onType={(type) => change(entry.key, (e) => changeType(e, type, rules))}
                    onRemoveOption={dropOption}
                    onRemoveSetting={(name) => {
                      change(entry.key, (e) => ({ ...e, q: removeSetting(e.q, name) }));
                      setSaid(t.settingRemoved);
                      later('q-title');
                    }}
                    onMove={(to) => reorder(index, to)}
                    onDelete={removeQuestion}
                  />
                  <div className="mt-8 flex justify-end md:hidden">
                    {index < list.length - 1 ? (
                      <HostButton onClick={() => show(list[index + 1].key)} className="-mr-3 px-3! text-accent">
                        {t.next} <ChevronRight aria-hidden className="size-5" />
                      </HostButton>
                    ) : (
                      list.length < rules.limits.questions && (
                        <HostButton onClick={add} className="-mr-3 px-3! text-accent">
                          <Plus aria-hidden className="size-5" /> {t.add}
                        </HostButton>
                      )
                    )}
                  </div>
                </div>
              </section>
              {/* The posts of the billboard. The undo notice ends in front of them, so all of the question can be scrolled free. */}
              <div aria-hidden className={cn('flex justify-between px-[14%] max-md:hidden', last ? 'h-60' : 'h-44')}>
                <div className="w-6 bg-cactus" />
                <div className="w-6 bg-cactus" />
              </div>
            </div>
          )}
          {preview && <PreviewColumn key={entry.key} {...preview} />}
          {notice}
        </main>
      )}

      {looking && preview && (
        <PreviewDialog
          {...preview}
          full={onPhone()}
          onClose={() => {
            setLooking(false);
            later('q-preview');
          }}
        />
      )}
      {asking && <Confirm title={t.newestTitle} body={t.newestBody} action={t.newestAction} onClose={() => setAsking(false)} onConfirm={openNewest} />}
      {leaving && trouble && (
        <Modal label={t.leaveTitle} alert onClose={() => setLeaving(false)}>
          <h2 className="text-2xl font-bold text-balance">{t.leaveTitle}</h2>
          <p className="mt-2 text-lg text-pretty">{t.leaveBody}</p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
            <HostButton primary onClick={() => setLeaving(false)}>
              {t.stay}
            </HostButton>
            <HostButton onClick={leaveNow} className="text-bad">
              {t.leave}
            </HostButton>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** What was deleted last, with the way to bring it back. Beside the list it stays in the column of the question, so it never covers the list. */
function Undo({ beside, name, full, onUndo, children }: { beside: boolean; name: string; full: string | null; onUndo: () => void; children: ReactNode }) {
  return (
    <div className={cn('pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]', beside && 'md:sticky md:col-start-2 md:row-start-1 md:self-end')}>
      <div data-undo className="night pointer-events-auto max-w-full rounded-2xl bg-cactus py-1.5 pr-1.5 pl-5 shadow-xl ring-1 ring-line max-lg:pt-3 lg:flex lg:items-center lg:gap-1">
        <p role="status" className="min-w-0 pr-3.5 break-words lg:pr-2">
          {name}
          {full && ` ${full}`}
        </p>
        <div className="flex shrink-0 items-center justify-between gap-1 max-lg:-ml-3">
          <HostButton id="undo" aria-disabled={full !== null} onClick={onUndo} className="px-3! text-accent">
            <Undo2 aria-hidden className="size-5" /> {t.undo}
          </HostButton>
          {children}
        </div>
      </div>
    </div>
  );
}
