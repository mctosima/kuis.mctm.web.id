import { cn } from '../shared';
import { id, score } from '../strings';
import type { GameState } from '../types';

const t = id.host;
const SIZES = ['text-8xl', 'text-6xl', 'text-4xl'];

export function Finish({ state }: { state: GameState }) {
  const { podium, leaderboard, key } = state.host!;
  const rest = podium ? leaderboard?.slice(podium.length) : leaderboard;
  return (
    <div className="flex flex-1 flex-col justify-center">
      <p className="text-2xl text-mute">{state.title}</p>
      <h1 className="text-3xl font-semibold">{t.done}</h1>
      {podium && podium.length > 0 && (
        <ol className="mt-[4vh] space-y-[2vh]">
          {podium.map((row, i) => (
            <li key={row.name} className={cn('flex items-baseline gap-[2vw] font-bold', SIZES[i])}>
              <span className="w-[5rem] shrink-0 text-accent tabular-nums">{row.rank}</span>
              <span className="min-w-0 truncate pb-[0.1em]">{row.name}</span>
              <span className="ml-auto text-[0.6em] font-semibold tabular-nums">{score(row.total)}</span>
            </li>
          ))}
        </ol>
      )}
      {rest && rest.length > 0 && (
        <ol className="mt-[4vh] divide-y divide-line border-t border-line text-2xl">
          {rest.map((row) => (
            <li key={row.name} className="flex gap-[2vw] py-3">
              <span className="w-[5rem] shrink-0 text-mute tabular-nums">{row.rank}</span>
              <span className="min-w-0 truncate">{row.name}</span>
              <span className="ml-auto tabular-nums">{score(row.total)}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-[4vh] text-xl text-mute">{t.thanks}</p>
      {key && (
        <section className="mt-[4vh]">
          <h2 className="text-3xl font-semibold">{t.key}</h2>
          <ol className="mt-3 space-y-2 text-2xl">
            {key.map((e) => (
              <li key={e.number}>
                {e.number}. {e.text} <strong className="font-semibold text-good">{e.correct}</strong>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
