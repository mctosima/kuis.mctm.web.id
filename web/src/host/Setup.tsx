import { useCallback, useEffect, useState } from 'react';
import { apiOrigin } from '../api';
import { Logo } from '../Logo';
import { gain, id } from '../strings';
import type { QuizInfo } from '../types';
import type { Room } from './HostApp';
import { HostButton } from './HostButton';

const t = id.host;
type Problem = { kind: 'not_teacher' | 'quiz_invalid' | 'failed' | 'offline'; detail?: string };

async function call<T>(path: string, method = 'GET'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiOrigin + path, { method });
  } catch {
    throw { kind: 'offline' } satisfies Problem;
  }
  const body = await res.json().catch(() => ({ error: 'offline' }));
  if (!res.ok) throw { kind: body.error, detail: body.detail } as Problem;
  return body;
}

export function Setup({ onOpen }: { onOpen: (room: Room) => void }) {
  const [quiz, setQuiz] = useState<QuizInfo | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const [opening, setOpening] = useState(false);

  const load = useCallback(() => {
    setProblem(null);
    call<QuizInfo>('/api/quiz').then(setQuiz, setProblem);
  }, []);
  useEffect(load, [load]);

  const open = () => {
    if (opening) return; // a second click would open a second room
    setOpening(true);
    call<{ code: string; token: string; join_url: string }>('/api/games', 'POST').then(
      (g) => onOpen({ type: 'host', code: g.code, token: g.token, joinUrl: g.join_url }),
      (p: Problem) => {
        setOpening(false);
        setProblem(p);
      },
    );
  };

  if (problem) {
    const notTeacher = problem.kind === 'not_teacher';
    const title = { not_teacher: t.notTeacher, quiz_invalid: t.quizBroken, failed: t.failed, offline: t.offline }[problem.kind];
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 role="alert" className="max-w-[30ch] text-4xl font-bold text-balance">
          {title ?? t.offline}
        </h1>
        {problem.detail && <p className="font-mono text-lg">{problem.detail}</p>}
        {notTeacher ? (
          <a href="/" className="text-xl font-semibold text-accent hover:underline">
            {t.joinInstead}
          </a>
        ) : (
          <HostButton primary onClick={load}>
            {t.retry}
          </HostButton>
        )}
      </main>
    );
  }
  if (!quiz) return null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-center px-8 py-12">
      <Logo className="w-72 text-xl" />
      <h1 className="mt-10 text-6xl font-bold text-balance">{quiz.title}</h1>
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
