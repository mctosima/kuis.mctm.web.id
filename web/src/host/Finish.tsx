import { Desert } from '../Desert';
import { Hat } from '../Logo';
import { Picture } from '../player/Picture';
import { RichText } from '../rich/RichText';
import { cn, wearsHat } from '../shared';
import { id, score } from '../strings';
import type { GameState } from '../types';

const t = id.host;

/** First place in the middle on the highest rock, second on the left, third on the right. */
const PLACES = [
  { column: 'col-start-2', name: 'text-6xl', long: 'text-4xl', rock: 'h-[24vh]' },
  { column: 'col-start-1', name: 'text-5xl', long: 'text-3xl', rock: 'h-[18vh]' },
  { column: 'col-start-3', name: 'text-4xl', long: 'text-3xl', rock: 'h-[14vh]' },
];

export function Finish({ state }: { state: GameState }) {
  const { podium, leaderboard, key } = state.host!;
  const places = podium?.length ? podium : null;
  const rest = podium ? leaderboard?.slice(podium.length) : leaderboard;
  return (
    <>
      <div className="on-sky relative flex flex-1 flex-col overflow-hidden bg-sky px-[4vw] pt-[3vh] text-ink">
        <Desert open={places !== null} className="absolute inset-x-0 bottom-0 h-[32vh] w-full" />
        <div className="relative pb-[4vh]">
          <p className="text-2xl text-mute">{state.title}</p>
          <h1 className="text-3xl font-semibold">{t.done}</h1>
        </div>
        {places ? (
          <ol className="relative mx-auto mt-auto grid w-full max-w-[150vh] grid-cols-3 items-end gap-x-[2vw] pb-[2vh]">
            {places.map((row, i) => (
              <li key={row.name} className={cn('row-start-1 min-w-0 text-center', PLACES[i].column)}>
                {wearsHat(row.rank, row.total) && <Hat className="mx-auto w-28" />}
                <p className={cn('mb-1 line-clamp-2 leading-tight font-bold break-words text-balance', row.name.length > 10 ? PLACES[i].long : PLACES[i].name)}>{row.name}</p>
                <div
                  className={cn(
                    'flex flex-col items-center justify-center bg-ground text-ember tabular-nums [clip-path:polygon(7%_0,93%_0,100%_100%,0_100%)]',
                    PLACES[i].rock,
                  )}
                >
                  <span className="text-4xl font-bold">{row.rank}</span>
                  <span className="text-3xl font-semibold">{score(row.total)}</span>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <div className="h-[24vh]" />
        )}
      </div>
      <div className="px-[4vw] pt-[3vh] pb-24">
        {rest && rest.length > 0 && (
          <ol className="mb-[3vh] divide-y divide-line text-2xl">
            {rest.map((row) => (
              <li key={row.name} className="flex gap-[2vw] py-3">
                <span className="w-[5rem] shrink-0 text-mute tabular-nums">{row.rank}</span>
                <span className="min-w-0 truncate">{row.name}</span>
                <span className="ml-auto tabular-nums">{score(row.total)}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="text-xl text-mute">{t.thanks}</p>
        {key && (
          <section className="mt-[4vh]">
            <h2 className="text-3xl font-semibold">{t.key}</h2>
            <ol className="mt-3 space-y-2 text-2xl">
              {key.map((e) => (
                <li key={e.number} className="break-words">
                  {e.number}. <RichText text={e.text} />{' '}
                  <strong className="font-semibold text-good">
                    <RichText text={e.correct} />
                  </strong>
                  {e.image && (
                    <div className="my-3 flex h-[24vh] items-center">
                      <Picture src={e.image} lazy className="max-h-full max-w-full" />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </>
  );
}
