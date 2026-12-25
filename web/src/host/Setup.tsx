import { ChevronLeft } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { call, offlineText, type Problem } from '../api';
import { Logo } from '../Logo';
import { cn } from '../shared';
import { gain, id } from '../strings';
import type { QuizInfo } from '../types';
import { inQuestion, summary } from './editor/questions.ts';
import type { Room } from './HostApp';
import { HostButton, HostLink, listAddress, resumeAddress, settingsAddress } from './HostButton';
import { useShownAgain } from './useShownAgain';

const t = id.host;
/** How many changed settings the start page names. */
const named = 3;

/** One quiz, just before its game is opened. running: this browser has a game that can go on; null while the server is asked.
 * Until then the buttons are hidden but keep their place, because the main button depends on the answer. */
export function Setup({ quiz: number, running, onOpen }: { quiz: string; running: boolean | null; onOpen: (room: Room) => void }) {
  const [quiz, setQuiz] = useState<QuizInfo | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const [opening, setOpening] = useState(false);

  const load = useCallback(() => {
    setProblem(null);
    call<QuizInfo>(`/api/quizzes/${encodeURIComponent(number)}`).then(setQuiz, setProblem);
  }, [number]);
  useEffect(load, [load]);
  useShownAgain(load);

  const open = () => {
    if (opening) return; // a second click would open a second room
    setOpening(true);
    call<{ code: string; token: string; join_url: string }>('/api/games', 'POST', { quiz: Number(number) }).then(
      (g) => onOpen({ type: 'host', code: g.code, token: g.token, joinUrl: g.join_url }),
      (p: Problem) => {
        setOpening(false);
        // Changed in another window. The page has the newest state and says what is missing.
        if (p.kind === 'quiz_unfinished') load();
        else setProblem(p);
      },
    );
  };

  if (problem) {
    const notTeacher = problem.kind === 'not_teacher';
    const missing = problem.kind === 'quiz_not_found';
    const wrongSettings = problem.kind === 'quiz_invalid' && Number(number) > 0; // the quiz file has no settings screen
    const titles: Partial<Record<Problem['kind'], string>> = {
      not_teacher: t.notTeacher, quiz_invalid: t.quizBroken, failed: t.failed, quiz_not_found: id.quizzes.missing, login_required: id.login.ended, not_host: id.login.notHost,
    };
    const title = titles[problem.kind];
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 role="alert" className="max-w-[30ch] text-4xl font-bold text-balance">
          {wrongSettings ? id.settings.broken : (title ?? offlineText)}
        </h1>
        {problem.detail && !wrongSettings && <p className="font-mono text-lg">{problem.detail}</p>}
        {notTeacher ? (
          <a href="/" className="text-xl font-semibold text-accent hover:underline">
            {t.joinInstead}
          </a>
        ) : missing ? (
          <BackToList />
        ) : wrongSettings ? (
          <HostLink primary href={settingsAddress(number)} className="min-h-14 px-8 text-xl">
            {id.settings.fix}
          </HostLink>
        ) : (
          <HostButton primary onClick={problem.kind === 'login_required' || problem.kind === 'not_host' ? () => location.reload() : load}>
            {problem.kind === 'login_required' ? id.login.again : t.retry}
          </HostButton>
        )}
        {!notTeacher && <Resume shown={running === true} className="-ml-5 text-accent" />}
      </main>
    );
  }
  if (!quiz) return null;

  const own = Number(number) > 0; // the sample can only be copied
  const editor = `/host?edit=${encodeURIComponent(number)}`;
  if (quiz.questions === 0) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-5xl flex-col items-start justify-center px-6 py-12 md:px-8">
        <BackToList />
        <h1 className="mt-4 max-w-full text-4xl font-bold break-words text-balance md:text-6xl">{quiz.title}</h1>
        <p className="mt-4 max-w-[45ch] text-2xl text-pretty">{id.quizzes.noQuestionsBody}</p>
        {own && (
          <HostLink primary href={editor} className="mt-10 min-h-14 px-8 text-xl">
            {id.editor.writeFirst}
          </HostLink>
        )}
        <Resume shown={running === true} className="mt-4 -ml-5 text-accent" />
      </main>
    );
  }
  const wrong = [...new Set(quiz.issues?.map((i) => i.question))].sort((a, b) => a - b);
  if (wrong.length > 0) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-center px-6 py-12 md:px-8">
        <Logo className="w-40 [&>p]:hidden" />
        <BackToList className="mt-6 self-start" />
        <h1 className="mt-2 text-4xl font-bold break-words text-balance md:text-6xl">{quiz.title}</h1>
        <p role="status" className="mt-4 text-2xl text-pretty">
          {id.quizzes.unfinishedBody(wrong.length, quiz.questions)}
        </p>
        <ul className="mt-6 divide-y divide-line rounded-3xl bg-tile px-6">
          {wrong.map((n) => (
            <li key={n} className="flex flex-wrap gap-x-6 py-4 text-xl">
              <span className="w-20 font-semibold tabular-nums">{id.editor.question(n)}</span>
              <span className="text-pretty">{summary(inQuestion(quiz.issues, n))!.text}</span>
            </li>
          ))}
        </ul>
        {own && (
          <HostLink primary href={editor} className="mt-10 min-h-14 self-start px-8 text-xl">
            {id.quizzes.complete}
          </HostLink>
        )}
        <Resume shown={running === true} className="mt-4 -ml-5 self-start text-accent" />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-center px-8 py-12">
      <Logo className="w-40 [&>p]:hidden" />
      <BackToList className="mt-6 self-start" />
      <h1 className="mt-2 text-6xl font-bold break-words text-balance">{quiz.title}</h1>
      <p className="mt-4 text-2xl text-pretty">
        {t.questions(quiz.questions)}
        {quiz.warmup && `, ${t.withWarmup}`}. {t.perQuestion(quiz.time_limit)}. {t.speed(quiz.speed_bonus)}
      </p>
      {quiz.discussion && (
        <p className="mt-2 text-xl text-pretty text-mute">
          {t.discussion} {id.revoteScoring[quiz.revote_scoring]}
        </p>
      )}
      {quiz.changed.length > 0 && (
        <p className="mt-2 text-xl text-pretty">
          {id.settings.summary(quiz.changed.slice(0, named).map(id.settings.is), Math.max(0, quiz.changed.length - named))}
        </p>
      )}
      {quiz.levels.length > 0 && (
        <table className="mt-10 w-full text-left text-xl">
          <caption className="pb-3 text-left font-semibold">{t.levels}</caption>
          <thead className="text-base text-mute">
            <tr className="border-b border-line">
              <th scope="col" className="py-2 font-medium">{t.level}</th>
              <th scope="col" className="py-2 font-medium">{t.ifRight}</th>
              <th scope="col" className="py-2 font-medium">{t.ifWrong}</th>
              <th scope="col" className="py-2 font-medium">{t.bestWhen}</th>
            </tr>
          </thead>
          <tbody>
            {quiz.levels.map((level) => (
              <tr key={level.label} className="border-b border-line">
                <th scope="row" className="py-3 pr-4 font-semibold wrap-anywhere">{level.label}</th>
                <td className="py-3 tabular-nums">{gain(level.correct)}</td>
                <td className="py-3 tabular-nums">{gain(level.wrong)}</td>
                <td className="py-3">{id.range(level)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className={cn('mt-10 flex flex-wrap items-center gap-4', running === null && 'invisible')}>
        <Resume primary shown={running === true} className={cn('px-8 max-sm:w-full max-sm:px-4', !running && 'order-last')} />
        <HostButton primary={!running} aria-disabled={opening} onClick={open} className={cn('min-h-14 px-8 text-xl max-sm:w-full', running && 'text-accent')}>
          {opening ? t.opening : t.open}
        </HostButton>
        {own && (
          <HostLink href={editor} className="min-h-14 text-xl text-accent">
            {id.quizzes.edit}
          </HostLink>
        )}
        {own && (
          <HostLink href={settingsAddress(number)} className="min-h-14 text-xl text-accent">
            {id.settings.short}
          </HostLink>
        )}
      </div>
    </main>
  );
}

/** Always takes its place, so the page does not move when the server's answer comes. */
function Resume({ primary, shown, className }: { primary?: boolean; shown: boolean; className?: string }) {
  return (
    <HostLink primary={primary} href={resumeAddress} className={cn('min-h-14 text-xl max-sm:text-lg max-sm:whitespace-normal', !shown && 'invisible', className)}>
      {id.quizzes.running}
    </HostLink>
  );
}

function BackToList({ className }: { className?: string }) {
  return (
    <a href={listAddress} className={cn('inline-flex min-h-11 items-center gap-1 text-xl font-semibold text-accent hover:underline', className)}>
      <ChevronLeft aria-hidden className="-ml-1 size-6" />
      {id.quizzes.title}
    </a>
  );
}
