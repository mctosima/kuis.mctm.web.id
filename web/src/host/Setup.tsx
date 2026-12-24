import { ChevronLeft } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { call, offlineText, type Problem } from '../api';
import { Logo } from '../Logo';
import { cn } from '../shared';
import { gain, id } from '../strings';
import type { QuizInfo } from '../types';
import type { Room } from './HostApp';
import { HostButton } from './HostButton';

const t = id.host;

/** One quiz, just before its game is opened. */
export function Setup({ quiz: number, onOpen }: { quiz: string; onOpen: (room: Room) => void }) {
  const [quiz, setQuiz] = useState<QuizInfo | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const [opening, setOpening] = useState(false);

  const load = useCallback(() => {
    setProblem(null);
    call<QuizInfo>(`/api/quizzes/${encodeURIComponent(number)}`).then(setQuiz, setProblem);
  }, [number]);
  useEffect(load, [load]);

  const open = () => {
    if (opening) return; // a second click would open a second room
    setOpening(true);
    call<{ code: string; token: string; join_url: string }>('/api/games', 'POST', { quiz: Number(number) }).then(
      (g) => onOpen({ type: 'host', code: g.code, token: g.token, joinUrl: g.join_url }),
      (p: Problem) => {
        setOpening(false);
        setProblem(p);
      },
    );
  };

  if (problem) {
    const notTeacher = problem.kind === 'not_teacher';
    const missing = problem.kind === 'quiz_not_found';
    const titles: Partial<Record<Problem['kind'], string>> = {
      not_teacher: t.notTeacher, quiz_invalid: t.quizBroken, failed: t.failed, quiz_not_found: id.quizzes.missing, login_required: id.login.ended, not_host: id.login.notHost,
    };
    const title = titles[problem.kind];
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 role="alert" className="max-w-[30ch] text-4xl font-bold text-balance">
          {title ?? offlineText}
        </h1>
        {problem.detail && <p className="font-mono text-lg">{problem.detail}</p>}
        {notTeacher ? (
          <a href="/" className="text-xl font-semibold text-accent hover:underline">
            {t.joinInstead}
          </a>
        ) : missing ? (
          <BackToList />
        ) : (
          <HostButton primary onClick={problem.kind === 'login_required' || problem.kind === 'not_host' ? () => location.reload() : load}>
            {problem.kind === 'login_required' ? id.login.again : t.retry}
          </HostButton>
        )}
      </main>
    );
  }
  if (!quiz) return null;

  if (quiz.questions === 0) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-5xl flex-col items-start justify-center px-8 py-12">
        <BackToList />
        <h1 className="mt-4 max-w-full text-6xl font-bold break-words text-balance">{quiz.title}</h1>
        <p className="mt-4 max-w-[45ch] text-2xl text-pretty">{id.quizzes.noQuestionsBody}</p>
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
                <th scope="row" className="py-3 font-semibold">{level.label}</th>
                <td className="py-3 tabular-nums">{gain(level.correct)}</td>
                <td className="py-3 tabular-nums">{gain(level.wrong)}</td>
                <td className="py-3">{id.range(level)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <HostButton primary aria-disabled={opening} onClick={open} className="mt-10 min-h-14 self-start px-8 text-xl">
        {opening ? t.opening : t.open}
      </HostButton>
    </main>
  );
}

function BackToList({ className }: { className?: string }) {
  return (
    <a href="/host" className={cn('inline-flex min-h-11 items-center gap-1 text-xl font-semibold text-accent hover:underline', className)}>
      <ChevronLeft aria-hidden className="-ml-1 size-6" />
      {id.quizzes.title}
    </a>
  );
}
