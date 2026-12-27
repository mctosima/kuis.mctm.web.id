import { Button } from 'konsta/react';
import { Check, X } from 'lucide-react';
import { Desert } from '../Desert';
import { Hat } from '../Logo';
import { RichText } from '../rich/RichText';
import { cn, wearsHat } from '../shared';
import { gain, id, score } from '../strings';
import type { GameState, RecapEntry } from '../types';
import { ZoomImage } from './Picture';

const t = id.player;

export function Recap({ state, onLeave }: { state: GameState; onLeave: () => void }) {
  const me = state.me!;
  const recap = me.recap ?? [];
  const relearn = recap.filter((e) => e.right === false && e.sure);
  return (
    <main>
      <div className="on-sky relative overflow-hidden bg-sky pt-[max(2rem,env(safe-area-inset-top))] pb-34 text-ink">
        <Desert sun={80} className="absolute inset-x-0 bottom-0 h-40 w-full" />
        <div className="relative mx-auto max-w-md px-5">
          <p className="text-mute">{t.done}</p>
          {wearsHat(me.rank, me.total) && <Hat className="mt-3 w-20" />}
          <h1 className="text-3xl font-bold break-words text-balance">{me.name}</h1>
          <p className="mt-4 text-6xl font-bold tabular-nums">{score(me.total)}</p>
          {me.rank !== null && (
            <p className="mt-1 text-xl">
              {t.rank} {t.rankOf(me.rank, me.of)}
            </p>
          )}
        </div>
      </div>
      <div className="relative -mt-6 rounded-t-3xl bg-surface">
        <div className="mx-auto max-w-md space-y-10 px-5 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))]">
          {relearn.length > 0 && (
            <section>
              <h2 className="text-2xl font-bold">{t.relearn}</h2>
              <p className="mt-1 text-mute">{t.relearnNote}</p>
              <Entries entries={relearn} />
            </section>
          )}
          {recap.length > 0 && (
            <section>
              <h2 className="text-2xl font-bold">{t.allAnswers}</h2>
              <Entries entries={recap} />
            </section>
          )}
          <Button large rounded tonal colors={{ tonalTextIos: 'text-accent', tonalBgIos: 'bg-tile active:bg-line' }} onClick={onLeave}>
            {t.another}
          </Button>
        </div>
      </div>
    </main>
  );
}

function Entries({ entries }: { entries: RecapEntry[] }) {
  return (
    <ol className="mt-4 divide-y divide-line rounded-2xl bg-tile px-4">
      {entries.map((e) => (
        <li key={e.number} className="py-4">
          <p className="font-semibold break-words text-pretty">
            {e.number}. <RichText text={e.text} />
          </p>
          {e.image && <ZoomImage src={e.image} lazy className="mt-3 h-32" />}
          <p className="mt-2 flex items-start gap-2">
            {e.right !== null && e.answer && (
              <>
                {e.right ? (
                  <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-good" strokeWidth={3} />
                ) : (
                  <X aria-hidden className="mt-0.5 size-5 shrink-0 text-bad" strokeWidth={3} />
                )}
                <span className="sr-only">{e.right ? t.right : t.wrong}: </span>
              </>
            )}
            <span className={cn('min-w-0 flex-1 break-words', !e.answer && 'text-mute')}>
              {e.answer ? <RichText text={e.answer} /> : t.missed}
              {e.level && <span className="text-mute"> ({e.level.toLowerCase()})</span>}
            </span>
            {e.points !== null && <span className="font-semibold tabular-nums">{gain(e.points)}</span>}
          </p>
          {e.right === false && (
            <p className="mt-1 break-words text-pretty">
              {id.correct}:{' '}
              <strong className="font-semibold">
                <RichText text={e.correct} />
              </strong>
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
