import { Check, ChevronLeft, ChevronRight, CircleAlert, ClipboardPaste, LoaderCircle, Plus, SlidersHorizontal, Smartphone, Undo2, X } from 'lucide-react';
import { type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { apiOrigin, call, type Problem } from '../../api';
import { cn } from '../../shared';
import { id } from '../../strings';
import type { QuizContent } from '../../types';
import { HostButton, listAddress, settingsAddress } from '../HostButton';
import { Hidden } from '../hidden.ts';
import { Confirm } from '../Modal';
import { useShownAgain } from '../useShownAgain';
import { type Answer, Autosave } from './autosave.ts';
import { copier } from './copy.ts';
import { isNameOf, prepare } from './image.ts';
import { ImageField } from './ImageField';
import { later, LeaveDialog, link, Opening, Scene, useLeaving } from './parts';
import { type Held, PasteWindow } from './PasteWindow';
import { PreviewColumn, PreviewDialog } from './PhonePreview';
import { QuestionForm } from './QuestionForm';
import { QuestionList } from './QuestionList';
import { changeType, content, emptyQuestion, type Entry, inQuestion, isDraft, move, phoneRules, problems, type Question, removeOption, removeSetting, report, restoreOption, setImage, sizeOf, type Rules } from './questions.ts';
import { inTime, refusal, refusedHost } from './saving.ts';
import { Message, Trouble } from './Trouble';
import { Uploads } from './uploads.ts';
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

async function put(quiz: number, sent: string, revision: string, closing: boolean, onIssues: (problem: Problem) => void): Promise<Answer> {
  try {
    const answer = await inTime<{ revision: string }>(path(quiz), 'PUT', { revision, questions: JSON.parse(sent) }, closing);
    return { kind: 'saved', revision: answer.revision };
  } catch (p) {
    const problem = p as Problem;
    if (problem.kind === 'questions_invalid') onIssues(problem);
    return refusal(problem);
  }
}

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
  return <Opening problem={problem} failed={t.loadFailed} onRetry={load} />;
}

type Removed =
  | { kind: 'question'; name: string; entry: Entry; index: number }
  | { kind: 'option'; name: string; key: number; index: number; text: string; correct: boolean }
  /** now: the image that took its place. */
  | { kind: 'image'; name: string; key: number; image: string; now?: string };

/** The picture that is pasted. Text goes first: cells of a spreadsheet come with a picture of themselves. */
const pictureIn = (data: DataTransfer) => {
  const file = [...data.files].find(({ type }) => type.startsWith('image/'));
  return file && (!data.types.includes('text/plain') || isNameOf(data.getData('text/plain'), file.name)) ? file : undefined;
};

/** On a phone, the question that is open is remembered in the browser history, so the back button returns to the list. */
const inHistory = (): number | undefined => history.state?.soal;
/** So is the window for questions from an AI, or the back button would leave the editor with everything that was pasted. */
const pasteInHistory = (): boolean => history.state?.tempel === true;
const onPhone = () => matchMedia('(width < 48rem)').matches;

function Board({ quiz: first, loaded }: { quiz: number; loaded: QuizContent }) {
  const [quiz, setQuiz] = useState(first);
  const [title, setTitle] = useState(loaded.title);
  const [rules, setRules] = useState<Rules>(loaded);
  const settings = useRef(loaded.settings);
  const host = useRef(loaded.host); // whose quiz it is; it can become a copy of another account
  const [list, setList] = useState(() => entries(loaded));
  const [open, setOpen] = useState<number | null>(() => (list[inHistory() ?? 0] ?? list[0])?.key ?? null);
  /** On a phone the list and the question are two screens. */
  const [inside, setInside] = useState(() => list.length > 0 && inHistory() !== undefined);
  const [removed, setRemoved] = useState<Removed[]>([]);
  const [told, setTold] = useState('');
  const [said, setSaid] = useState('');
  const [asking, setAsking] = useState(false);
  const [looking, setLooking] = useState(false);
  const [pasting, setPasting] = useState(pasteInHistory); // a reload keeps the place in the history, so the window too
  const [held, setHeld] = useState<Held>({ questions: 0, text: false });
  /** The paste window went back in the history by itself. */
  const wentBack = useRef(false);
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
      if (wentBack.current) return void (wentBack.current = false);
      if (pasting || pasteInHistory()) return setPasting(pasteInHistory());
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

  const landed = useRef<(key: number, image: string) => void>(() => {});
  const [uploads] = useState(() => new Uploads((key, image) => landed.current(key, image)));
  const sending = useSyncExternalStore(uploads.subscribe, () => uploads.all);
  const waiting = list.filter((e) => sending.has(e.key));
  const failedImage = waiting.find((e) => sending.get(e.key)?.failed);
  const lostImage = waiting.some((e) => !sending.get(e.key)?.failed || sending.get(e.key)?.again);
  const refusedImages = waiting.filter((e) => sending.get(e.key)?.failed && !sending.get(e.key)?.again).length;
  // The question can have moved, and even be deleted: then it has the image when it is brought back.
  useLayoutEffect(() => {
    landed.current = (key, image) => {
      const at = list.findIndex((e) => e.key === key);
      const old = list[at]?.q.image;
      if (document.getElementById('q-image')?.contains(document.activeElement)) later('q-image');
      const place = (e: Entry): Entry => (e.key === key ? { ...e, q: setImage(e.q, image) } : e);
      // At once, so the page already counts as unsaved when the upload stops doing so. In between, a teacher who is leaving would lose the image.
      flushSync(() => {
        setList((all) => all.map(place));
        setRemoved((all) => [
          ...all.map((r) => (r.kind === 'question' ? { ...r, entry: place(r.entry) } : r)),
          ...(old ? [{ kind: 'image' as const, name: t.image.replaced(at + 1), key, image: old, now: image }] : []),
        ]);
      });
      if (at >= 0 && !old) setSaid(t.image.added(at + 1));
      setTimeout(() => auto.leave()); // once the page knows of it, saving need not wait
    };
  });
  const addImage = (key: number, file: Blob) => {
    const { images } = rules;
    if (!images) return;
    let ready: Blob | undefined; // trying again starts with sending
    void uploads.start(key, async () => {
      ready ??= await prepare(file, images);
      if (host.current === undefined) throw { kind: 'failed' } satisfies Problem; // without it, the image could go to another account
      return (await inTime<{ key: string }>(`/api/images?host=${host.current}`, 'POST', ready)).key;
    });
  };
  // The page is hidden until the same teacher is logged in again.
  const hidden = useContext(Hidden);
  useEffect(() => {
    if (hidden) return;
    if (document.getElementById('q-image')?.contains(document.activeElement)) later('q-image'); // the link to log in goes away
    uploads.loggedIn();
  }, [hidden, uploads]);
  const receive = (event: { preventDefault: () => void }, file?: File) => {
    if (!rules.images || !file || !entry) return;
    event.preventDefault();
    addImage(entry.key, file); // the focus stays, because the teacher can be typing
  };

  const { leaving, stay, leaveNow, link: way } = useLeaving(auto, dirty || held.questions > 0 || lostImage, refusedImages);
  const losing = lostImage || held.questions > 0 || (pasting && held.text);
  useEffect(() => {
    if (!losing) return;
    const warn = (e: BeforeUnloadEvent) => auto.awake && e.preventDefault(); // asleep: the teacher has already chosen to leave
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [auto, losing]);

  // The settings can have been changed on their own page meanwhile. Only they are read again: the questions stay as they are on this page.
  const refresh = useCallback(() => {
    const asked = target.current;
    inTime<QuizContent>(path(asked)).then(
      (newest) => {
        if (asked !== target.current) return; // it has become another quiz
        settings.current = newest.settings;
        host.current ??= newest.host;
        setRules((old) => ({ ...old, phone: newest.phone, images: newest.images }));
      },
      () => {}, // the next save says what is wrong
    );
  }, []);
  useShownAgain(refresh);
  useEffect(() => {
    const seen = () => !document.hidden && refresh();
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [refresh]);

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
  const openPaste = () => {
    if (!pasteInHistory()) history.pushState({ ...history.state, tempel: true }, ''); // after a reload it still is there
    setPasting(true);
  };
  const closePaste = () => {
    setPasting(false);
    if (!pasteInHistory()) return;
    wentBack.current = true;
    history.back();
  };
  /** Adds them at the end. The automatic saving does the rest, so the server checks them like any other question. */
  const addPasted = (questions: Question[], waiting: number) => {
    const made = questions.map((q): Entry => ({ key: ++lastKey, q }));
    setList((all) => [...all.map((e) => ({ ...e, fresh: false })), ...made]);
    setOpen(made[0].key);
    setTold(t.paste.added(made.length, list.length + 1, waiting));
    closePaste();
    later(`row-${made[0].key}`);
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
  const dropImage = () => {
    setRemoved((all) => [...all, { kind: 'image', key: entry.key, image: entry.q.image!, name: t.image.removed(index + 1) }]);
    change(entry.key, (e) => ({ ...e, q: setImage(e.q) }));
    later('undo');
  };
  const last = removed.at(-1);
  const home = last && last.kind !== 'question' ? list.find((e) => e.key === last.key) : undefined;
  const full = !last ? null
    : last.kind === 'question' ? (list.length >= rules.limits.questions ? t.undoFullQuestions : null)
    : last.kind === 'image' ? (home && home.q.image === last.now ? null : t.undoFullImage)
    : !home || home.q.options.length >= (sizeOf(rules, home.q.type)?.max ?? Infinity) ? t.undoFullOptions
    : null;
  const undo = () => {
    if (!last || full) return;
    if (last.kind === 'question') {
      setList((all) => all.toSpliced(last.index, 0, { ...last.entry, fresh: false }));
      show(last.entry.key);
    } else {
      change(last.key, (e) => ({ ...e, q: last.kind === 'image' ? setImage(e.q, last.image) : restoreOption(e.q, last.index, last.text, last.correct) }));
      if (last.key !== open) show(last.key);
    }
    setRemoved((all) => all.slice(0, -1));
    setSaid(t.undone);
    later({ question: 'q-title', option: 'q-options', image: 'q-image' }[last.kind]);
  };
  const lostCorrect = entry !== undefined && entry.q.correct === 0 && removed.some((r) => r.kind === 'option' && r.key === entry.key && r.correct);

  /** Opens a question at the first field that needs attention. */
  const goTo = (at: number) => {
    show(list[at].key);
    const issue = wrong[at].find((i) => !isDraft(i)) ?? wrong[at][0];
    const places: Record<string, string> = {
      explanation_too_long: 'q-explanation', correct_missing: 'q-options', correct_invalid: 'q-options', options_too_few: 'q-options', options_too_many: 'q-options',
      type_unknown: 'q-type', image_unknown: 'q-image', setting_invalid: 'q-setting',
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
      const made = await copy(title, now, { id: target.current, settings: settings.current });
      target.current = made.id;
      setQuiz(made.id);
      setTitle(made.title);
      setRules((old) => ({ ...old, phone: made.phone, images: made.images }));
      // Another account has none of the images, also not those that "Kembalikan" would bring back.
      const other = made.host !== host.current;
      const gone = (image?: string) => image !== undefined && (other || made.leftOut.includes(image));
      host.current = made.host;
      // Before saving starts again, or the images would be sent once more.
      flushSync(() => {
        setList((all) => all.map((e) => (e.q.image && made.leftOut.includes(e.q.image) ? { ...e, q: setImage(e.q) } : e)));
        setRemoved((all) =>
          all.flatMap((r): Removed[] =>
            r.kind === 'image' ? (gone(r.image) ? [] : [{ ...r, now: gone(r.now) ? undefined : r.now }])
            : r.kind === 'question' && gone(r.entry.q.image) ? [{ ...r, entry: { ...r.entry, q: setImage(r.entry.q) } }]
            : [r],
          ),
        );
      });
      history.replaceState(history.state, '', address(made.id)); // a reload opens the new quiz
      auto.adopt(made.content, made.revision); // what was typed in the meantime is saved next
      setTold([t.asNewDone(made.title), stop === 'quiz_changed' && t.oldKept, made.leftOut.length > 0 && t.image.leftOut(made.leftOut.length)].filter(Boolean).join(' '));
    });
  const openNewest = () =>
    wayOut('newest', async () => {
      const newest = await inTime<QuizContent>(path(target.current));
      const next = entries(newest);
      setRules(newest);
      settings.current = newest.settings;
      host.current = newest.host;
      setTitle(newest.title);
      setList(next);
      setOpen(next[0]?.key ?? null);
      setRemoved([]);
      uploads.clear();
      auto.adopt(content(next), newest.revision, content(next));
      setTold(t.newestDone);
      if (!next.length && inside) toList();
    });

  /** Without images from the server there is no address for it either. */
  const picture = entry?.q.image && rules.images ? new URL(rules.images.url, apiOrigin).href + entry.q.image : undefined;
  const noImage = entry !== undefined && wrong[index].some((i) => i.code === 'image_unknown');
  const preview = entry && { question: entry.q, image: picture, index, total: list.length, phone: phoneRules(entry.q, wrong[index], rules) };

  const pill = 'rounded-full bg-tile px-3 py-1.5';
  const status = trouble ? (
    <button type="button" onClick={() => (window.scrollTo(0, 0), box.current?.focus())} className={cn('inline-flex min-h-11 items-center gap-2 font-semibold text-bad', pill)}>
      <CircleAlert aria-hidden className="size-5 shrink-0" /> {t.notSaved}
    </button>
  ) : failedImage ? (
    <button type="button" onClick={() => (show(failedImage.key), later('q-image'))} className={cn('inline-flex min-h-11 items-center gap-2 font-semibold text-bad', pill)}>
      <CircleAlert aria-hidden className="size-5 shrink-0" /> {t.image.failed}
    </button>
  ) : list.length === 0 && !dirty ? null : (
    <p id="status" className={cn('inline-flex items-center gap-2 text-mute', pill)}>
      {dirty || waiting.length ? <LoaderCircle aria-hidden className="size-5 shrink-0" /> : <Check aria-hidden className="size-5 shrink-0" />}
      {waiting.length ? t.image.sending : dirty ? t.saving : t.saved}
    </p>
  );
  const hasRoom = list.length < rules.limits.questions;
  const addButton = (
    <>
      {hasRoom ? (
        <HostButton primary onClick={add} className="w-full">
          <Plus aria-hidden className="size-5" /> {t.add}
        </HostButton>
      ) : (
        <p className="py-2 text-mute">{t.fullQuiz(rules.limits.questions)}</p>
      )}
      {/* A full quiz takes no more, but those that wait there must stay in reach. */}
      {(hasRoom || held.questions > 0) && (
        <HostButton onClick={openPaste} className="mt-2 w-full bg-tile hover:bg-cactus!">
          <ClipboardPaste aria-hidden className="size-5" /> {t.paste.open}
        </HostButton>
      )}
    </>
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
            {...way(listAddress)}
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
          <div className="mt-8 flex flex-wrap gap-3">
            <HostButton primary id="first" onClick={add} className="min-h-14 px-8 text-xl">
              {t.writeFirst}
            </HostButton>
            <HostButton onClick={openPaste} className="min-h-14 px-8 text-xl ring-2 ring-accent">
              <ClipboardPaste aria-hidden className="size-6" /> {t.paste.open}
            </HostButton>
          </div>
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
              <a {...way(settingsAddress(quiz))} className={cn(link, 'mt-1 -mb-2 hover:underline')}>
                <SlidersHorizontal aria-hidden className="mr-1 size-5 shrink-0" /> {id.settings.title}
              </a>
            </div>
            {/* The post of the signpost. */}
            <div aria-hidden className="relative -z-10 max-md:hidden">
              <div className="absolute -top-2 left-32 h-[200vh] w-4 bg-cactus" />
            </div>
            <div data-scroll className="min-h-0 overscroll-contain md:-mx-1 md:overflow-y-auto md:px-1 md:py-1">
              <QuestionList list={list} rules={rules} uploads={sending} open={open} onOpen={show} onMove={reorder} />
            </div>
            <div className="night pt-3">{addButton}</div>
          </nav>

          {entry && (
            <div className={cn('min-w-0 md:col-start-2 md:row-start-1', !inside && 'max-md:hidden')}>
              <section aria-labelledby="q-title" className={cn('border-ground bg-surface px-4 max-md:min-h-[85dvh] max-md:rounded-t-3xl max-md:border-t-8 max-md:pt-4 md:rounded-3xl md:border-8 md:p-6 lg:p-8', last ? 'pb-60' : 'pb-32')}>
                <div
                  onBlur={() => auto.leave()}
                  onPaste={(e) => receive(e, pictureIn(e.clipboardData))}
                  onDragOver={(e) => rules.images && e.dataTransfer.types.includes('Files') && e.preventDefault()}
                  onDrop={(e) => receive(e, e.dataTransfer.files[0])}
                >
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
                    image={
                      rules.images || noImage ? (
                        <ImageField
                          src={picture}
                          upload={sending.get(entry.key)}
                          unknown={noImage}
                          address={address(quiz)}
                          onFile={rules.images && ((file) => (addImage(entry.key, file), later('q-image')))}
                          onCancel={() => (uploads.cancel(entry.key), later('q-image'))}
                          onRemove={dropImage}
                        />
                      ) : (
                        entry.q.image && <p className="mt-3 text-pretty text-mute">{t.image.off}</p>
                      )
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
      {/* Out of the way while the login has ended: the page behind it says so, and what was pasted comes back after logging in again. */}
      <PasteWindow
        open={pasting && trouble !== 'login_required' && trouble !== 'not_host'}
        rules={rules}
        room={rules.limits.questions - list.length}
        onClose={closePaste}
        onAdd={addPasted}
        onHold={setHeld}
      />
      {asking && <Confirm title={t.newestTitle} body={t.newestBody} action={t.newestAction} onClose={() => setAsking(false)} onConfirm={openNewest} />}
      {leaving && trouble && <LeaveDialog onStay={stay} onLeave={leaveNow} />}
      {leaving && !dirty && !held.questions && lostImage && <LeaveDialog title={t.image.leaveTitle} body={t.image.leaveBody} action={t.image.leave} onStay={stay} onLeave={leaveNow} />}
      {leaving && !dirty && held.questions > 0 && <LeaveDialog title={t.paste.leaveTitle} body={t.paste.leaveBody(held.questions)} action={t.paste.leave} onStay={stay} onLeave={leaveNow} />}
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
