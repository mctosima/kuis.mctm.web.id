import { id } from '../strings';
import type { GameState } from '../types';

const t = id.host;

/** After a server restart, until the teacher sees that the class is back. */
export function Paused({ state }: { state: GameState }) {
  const { players } = state.host!;
  return (
    <>
      <p className="pt-2 text-2xl">{state.warmup ? id.warmupNote : id.questionOf(state.number, state.total)}</p>
      <div className="flex flex-1 flex-col justify-center">
        <h1 role="status" className="text-6xl font-bold text-balance">
          {id.paused}
        </h1>
        <p className="mt-6 max-w-[50ch] text-2xl text-pretty">{t.pausedBody}</p>
        <p aria-live="polite" className="mt-[4vh] text-3xl font-semibold tabular-nums">
          {t.back(players.filter((p) => p.connected).length, players.length)}
        </p>
      </div>
    </>
  );
}
