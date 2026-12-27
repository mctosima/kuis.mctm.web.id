import { PencilLine } from 'lucide-react';
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { call, offlineText, type Problem } from '../api';
import { Logo } from '../Logo';
import { id } from '../strings';
import type { QuizEntry, QuizList as List } from '../types';
import { HostButton, HostLink, reportAddress, resumeAddress, settingsAddress } from './HostButton';
import { Modal } from './Modal';
import { useShownAgain } from './useShownAgain';

const t = id.quizzes;

type TitleAsk = { kind: 'create' } | { kind: 'rename' | 'copy'; quiz: QuizEntry };
type Dialog = TitleAsk | { kind: 'delete'; quiz: QuizEntry };

const describe = ({ kind }: Problem) => t.problems[kind] ?? offlineText;

/** running: this browser has a game that can go on. */
export function QuizList({ running }: { running: boolean }) {
  const [list, setList] = useState<List | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [done, setDone] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(() => {
    setProblem(null);
    return call<List>('/api/quizzes').then(setList, setProblem);
  }, []);
  useEffect(() => void load(), [load]);
  const again = useCallback(() => {
    setDialog(null); // it is still busy with the quiz that was just created
    void load();
  }, [load]);
  useShownAgain(again);

  /** The change is saved. Show the new list first, so the dialog never closes on an old one. */
  const finish = (message: string) =>
    load().then(() => {
      setDialog(null);
      setDone(message);
      if (dialog?.kind === 'delete') setTimeout(() => heading.current?.focus()); // its button is gone
    });

  const close = (stale: boolean) => {
    setDialog(null);
    if (stale) void load();
  };

  if (problem?.kind === 'not_teacher') {
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 role="alert" className="max-w-[30ch] text-4xl font-bold text-balance">
          {id.host.notTeacher}
        </h1>
        <a href="/" className="text-xl font-semibold text-accent hover:underline">
          {id.host.joinInstead}
        </a>
      </main>
    );
  }
  if (!list && !problem) return null;

  return (
    <main className="mx-auto max-w-5xl px-6 pt-8 pb-16 sm:pt-20">
      <Logo className="w-40 [&>p]:hidden" />
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 ref={heading} tabIndex={-1} className="text-5xl font-bold text-balance">
          {t.title}
        </h1>
        {list && (
          <div className="flex flex-wrap items-center gap-2">
            <HostLink href={reportAddress()} className="min-h-12 text-lg text-accent">
              {id.report.list}
            </HostLink>
            <HostButton primary onClick={() => setDialog({ kind: 'create' })} className="min-h-12 px-6 text-lg">
              {t.create}
            </HostButton>
          </div>
        )}
      </div>
      {running && (
        <HostLink href={resumeAddress} className="mt-4 -ml-5 text-xl text-accent">
          {t.running}
        </HostLink>
      )}
      <p role="status" className="mt-3 min-h-7 text-lg break-words text-mute">
        {done}
      </p>
      {problem && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p role="alert" className="text-xl font-semibold text-bad">
            {problem.kind === 'failed' ? id.host.listFailed : describe(problem)}
          </p>
          <HostButton onClick={() => (problem.kind === 'login_required' ? location.reload() : load())}>{id.host.retry}</HostButton>
        </div>
      )}
      {list && (
        <>
          {list.quizzes.length === 0 ? (
            <p className="mt-3 max-w-[50ch] text-xl text-pretty">{t.none}</p>
          ) : (
            <Rows>
              {list.quizzes.map((quiz) => (
                <Row key={quiz.id} quiz={quiz}>
                  <HostLink href={editorOf(quiz)} aria-label={`${quiz.questions === 0 ? t.write : t.edit} ${quiz.title}`}>
                    {quiz.questions === 0 ? t.write : t.edit}
                  </HostLink>
                  <HostLink href={settingsAddress(quiz.id)} aria-label={`${id.settings.short} ${quiz.title}`}>
                    {id.settings.short}
                  </HostLink>
                  <RowButton label={t.rename} quiz={quiz} onClick={() => setDialog({ kind: 'rename', quiz })} />
                  <RowButton label={t.copy} quiz={quiz} onClick={() => setDialog({ kind: 'copy', quiz })} />
                  <RowButton label={t.delete} quiz={quiz} onClick={() => setDialog({ kind: 'delete', quiz })} className="text-bad" />
                </Row>
              ))}
            </Rows>
          )}
          <h2 className="mt-12 text-2xl font-bold">{t.sample}</h2>
          {list.sample ? (
            <Rows>
              <Row quiz={list.sample}>
                <RowButton label={t.copy} quiz={list.sample} onClick={() => setDialog({ kind: 'copy', quiz: list.sample! })} />
              </Row>
            </Rows>
          ) : (
            <p className="mt-3 text-lg">
              {id.host.quizBroken} <span className="font-mono text-base break-words">{list.sample_error}</span>
            </p>
          )}
          {dialog?.kind === 'delete' ? (
            <DeleteDialog quiz={dialog.quiz} onClose={close} onDone={finish} />
          ) : (
            dialog && <TitleDialog ask={dialog} max={list.title_max} onClose={close} onDone={finish} />
          )}
        </>
      )}
    </main>
  );
}

const Rows = ({ children }: { children: ReactNode }) => <ul className="mt-3 divide-y divide-line overflow-hidden rounded-3xl bg-tile">{children}</ul>;

const editorOf = ({ id }: { id: number }) => `/host?edit=${id}`;

function Row({ quiz, children }: { quiz: QuizEntry; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 px-6 py-4">
      <div className="min-w-0 flex-1 basis-80">
        <a href={quiz.questions === 0 ? editorOf(quiz) : `/host?kuis=${quiz.id}`} className="inline-block max-w-full py-1 text-2xl font-semibold break-words text-accent hover:underline">
          {quiz.title}
        </a>
        <p className="text-lg text-mute tabular-nums">{quiz.questions === 0 ? t.noQuestions : id.host.questions(quiz.questions)}</p>
        {quiz.questions > 0 && quiz.unfinished > 0 && (
          <p className="flex items-center gap-2 text-lg font-medium text-accent">
            <PencilLine aria-hidden className="size-5 shrink-0" /> {t.unfinished(quiz.unfinished)}
          </p>
        )}
      </div>
      <div className="-mx-5 flex flex-wrap">{children}</div>
    </li>
  );
}

function RowButton({ label, quiz, onClick, className }: { label: string; quiz: QuizEntry; onClick: () => void; className?: string }) {
  return (
    <HostButton onClick={onClick} aria-label={`${label} ${quiz.title}`} className={className}>
      {label}
    </HostButton>
  );
}

interface DialogProps {
  /** stale: the list on the page is out of date. */
  onClose: (stale: boolean) => void;
  onDone: (message: string) => Promise<void>;
}

/** Runs one change at a time. The dialog stays open until the server has answered. */
function useSaving(onClose: DialogProps['onClose']) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const save = (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    work().catch((p: Problem) => {
      setBusy(false);
      setProblem(p);
    });
  };
  const close = () => !busy && onClose(problem?.kind === 'quiz_not_found');
  return { busy, problem, save, close };
}

function TitleDialog({ ask, max, onClose, onDone }: DialogProps & { ask: TitleAsk; max: number }) {
  const { busy, problem, save, close } = useSaving(onClose);
  const [title, setTitle] = useState(() =>
    ask.kind === 'create' ? '' : ask.kind === 'rename' ? ask.quiz.title : [...t.copyTitle(ask.quiz.title)].slice(0, max).join(''),
  );
  const label = { create: t.create, rename: t.rename, copy: t.copy }[ask.kind];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(async () => {
      if (ask.kind === 'rename') {
        const { title: now } = await call<{ title: string }>(`/api/quizzes/${ask.quiz.id}`, 'PATCH', { title });
        return onDone(t.renamed(now));
      }
      const made = await call<QuizEntry>('/api/quizzes', 'POST', { title, from: ask.kind === 'copy' ? ask.quiz.id : undefined });
      if (ask.kind === 'create') return location.assign(editorOf(made)); // busy until this page is gone
      return onDone(t.created(made.title));
    });
  };
  return (
    <Modal label={label} onClose={close}>
      <form onSubmit={submit}>
        <h2 className="text-2xl font-bold">{label}</h2>
        <label className="mt-5 block text-lg font-semibold" htmlFor="quiz-title">
          {t.name}
        </label>
        <input
          id="quiz-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => event.target.select()}
          autoFocus
          aria-required
          maxLength={max}
          autoComplete="off"
          aria-invalid={problem?.kind === 'title_invalid'}
          aria-describedby={problem ? 'quiz-title-error' : undefined}
          className="mt-2 min-h-12 w-full rounded-xl border-2 border-line bg-surface px-4 text-xl"
        />
        {problem && (
          <p id="quiz-title-error" role="alert" className="mt-3 text-lg font-semibold text-pretty text-bad">
            {describe(problem)}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <HostButton aria-disabled={busy} onClick={close}>
            {id.host.cancel}
          </HostButton>
          <HostButton primary type="submit" aria-disabled={busy}>
            {ask.kind === 'create' ? (busy ? t.creating : t.createAndWrite) : busy ? t.saving : t.save}
          </HostButton>
        </div>
      </form>
    </Modal>
  );
}

function DeleteDialog({ quiz, onClose, onDone }: DialogProps & { quiz: QuizEntry }) {
  const { busy, problem, save, close } = useSaving(onClose);
  const remove = () => save(() => call(`/api/quizzes/${quiz.id}`, 'DELETE').then(() => onDone(t.deleted(quiz.title))));
  return (
    <Modal label={t.deleteTitle(quiz.title)} alert onClose={close}>
      <h2 className="text-2xl font-bold break-words text-balance">{t.deleteTitle(quiz.title)}</h2>
      <p className="mt-2 text-lg text-pretty">{t.deleteBody}</p>
      {problem && (
        <p role="alert" className="mt-3 text-lg font-semibold text-pretty text-bad">
          {describe(problem)}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <HostButton aria-disabled={busy} onClick={close}>
          {id.host.cancel}
        </HostButton>
        <HostButton danger aria-disabled={busy} onClick={remove}>
          {busy ? t.deleting : t.delete}
        </HostButton>
      </div>
    </Modal>
  );
}
