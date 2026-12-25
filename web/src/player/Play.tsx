import { Check, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Campfire, Desert } from '../Desert';
import { Clock, cn, Letter } from '../shared';
import { gain, id, score, spacedCode } from '../strings';
import type { GameState } from '../types';

interface Props {
  state: GameState;
  deadline: number | null;
  send: (message: object) => void;
}

const t = id.player;

/** One phase on the phone. The parent remounts it whenever the phase changes. */
export function Play({ state, deadline, send }: Props) {
  if (state.phase === 'lobby') return <Lobby state={state} />;
  const tag = state.warmup ? id.warmup : id.questionOf(state.number, state.total);
  const multiplier = !state.warmup && state.question && state.question.multiplier !== 1;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <header className="flex min-h-9 items-center justify-between gap-3 text-mute">
        <p>
          {tag}
          {state.phase === 'revote' && <>, {id.revoteTag.toLowerCase()}</>}
          {multiplier && <strong className="ml-2 font-semibold text-ink">{id.multiplier(state.question!.multiplier)}</strong>}
        </p>
        <Clock deadline={state.phase === 'result' ? null : deadline} className="-mr-[0.3em] text-2xl" />
      </header>
      {(state.phase === 'question' || state.phase === 'revote') && <Answer state={state} send={send} />}
      {state.phase === 'paused' && <Paused />}
      {state.phase === 'closed' && <Closed state={state} />}
      {state.phase === 'discussion' && <Discussion state={state} />}
      {state.phase === 'result' && <Result state={state} />}
    </main>
  );
}

function Lobby({ state }: { state: GameState }) {
  return (
    <main className="on-sky flex min-h-dvh flex-col overflow-hidden bg-sky text-ink">
      <div className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-6">
        <p className="text-mute">
          {state.title}, {id.join.code.toLowerCase()} <span className="tabular-nums">{spacedCode(state.code)}</span>
        </p>
        <h1 className="mt-2 text-4xl font-bold break-words text-balance">{t.hello(state.me!.name)}</h1>
        <p role="status" className="mt-4 text-xl text-pretty">
          {t.lobby}
        </p>
      </div>
      <div className="relative mb-20 h-54 shrink-0 short:mb-8 flat:hidden">
        <Desert className="absolute inset-0 size-full">
          <Campfire />
        </Desert>
      </div>
    </main>
  );
}

function Answer({ state, send }: Omit<Props, 'deadline'>) {
  const { question, levels, me } = state;
  const [pick, setPick] = useState(me!.answer?.option ?? null);
  if (!question) return null;
  if (me!.answer?.locked) return <Locked state={state} />;

  const hidden = question.text === '';
  if (pick === null || !levels) {
    return (
      <section className="flex flex-1 flex-col">
        <h1 className="my-6 text-2xl font-bold break-words text-balance">{hidden ? t.pickLetter : question.text}</h1>
        <ul className={cn('mt-auto grid gap-3', hidden && 'grid-cols-2')}>
          {question.options.map((text, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => {
                  setPick(i);
                  send({ type: 'answer', option: i });
                }}
                className={cn(
                  'flex w-full items-center gap-4 rounded-2xl bg-tile px-4 py-3 text-left shadow-sm hover:bg-tile/70 active:bg-line',
                  hidden ? 'min-h-28 justify-center text-4xl' : 'min-h-16 text-lg',
                )}
              >
                <Letter option={i} />
                {!hidden && <span className="min-w-0 break-words">{text}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="flex flex-1 flex-col">
      <div className="my-6">
        <p className="text-mute">{t.yourAnswer}</p>
        <Choice state={state} option={pick} className="mt-1 text-xl font-semibold" />
        <button type="button" onClick={() => setPick(null)} className="-ml-2 mt-1 min-h-11 rounded-lg px-2 font-medium text-accent hover:underline">
          {t.change}
        </button>
      </div>
      <h1 className="mt-auto mb-4 text-3xl font-bold text-balance">{t.howSure}</h1>
      <ul className="grid grid-cols-1 gap-3">
        {levels.map((level, i) => (
          <li key={level.label}>
            <button
              type="button"
              onClick={() => send({ type: 'answer', option: pick, level: i })}
              className="w-full rounded-2xl bg-tile px-4 py-3.5 text-left shadow-sm hover:bg-tile/70 active:bg-line"
            >
              <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="max-w-full text-lg font-semibold break-words">{level.label}</span>
                <span className="whitespace-nowrap tabular-nums">
                  <span className="font-semibold text-good">{gain(level.correct)}</span>
                  <span className="text-mute"> {t.ifRight}, </span>
                  <span className={cn('font-semibold', level.wrong < 0 && 'text-bad')}>{gain(level.wrong)}</span>
                  <span className="text-mute"> {t.ifWrong}</span>
                </span>
              </span>
              {state.warmup && <span className="mt-1 block text-mute">{id.range(level)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Choice({ state, option, className }: { state: GameState; option: number; className?: string }) {
  return (
    <p className={cn('flex items-center gap-3 break-words', className)}>
      <Letter option={option} />
      <span className="min-w-0">{state.question!.options[option]}</span>
    </p>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <section className="flex flex-1 flex-col justify-center gap-4 pb-10">{children}</section>;
}

function OwnAnswer({ state, label }: { state: GameState; label: string }) {
  const answer = state.me!.answer;
  if (!answer) return <p className="text-lg">{t.noAnswer}</p>;
  return (
    <div className="rounded-2xl bg-tile px-4 py-3.5">
      <p className="text-mute">{label}</p>
      <Choice state={state} option={answer.option} className="mt-1 text-lg font-semibold" />
      {state.levels && <p className="mt-1 break-words">{state.levels[answer.level].label}</p>}
      {!answer.saved && state.phase !== 'question' && state.phase !== 'revote' && <p className="mt-1 text-mute">{t.saving}</p>}
    </div>
  );
}

function Locked({ state }: { state: GameState }) {
  return (
    <Centered>
      <h1 role="status" className="text-3xl font-bold text-balance">
        {state.me!.answer!.saved ? t.lockedIn : t.saving}
      </h1>
      <OwnAnswer state={state} label={t.yourAnswer} />
      {/* Keeps its space while saving, so the answer above does not jump. */}
      <p className={cn('text-lg text-mute', !state.me!.answer!.saved && 'invisible')}>{t.waiting}</p>
    </Centered>
  );
}

function Closed({ state }: { state: GameState }) {
  return (
    <Centered>
      <h1 role="status" className="text-3xl font-bold text-balance">
        {t.closed}
      </h1>
      <OwnAnswer state={state} label={t.yourAnswer} />
      <p className="text-lg text-mute">{t.lookUp}</p>
    </Centered>
  );
}

function Paused() {
  return (
    <Centered>
      <h1 role="status" className="text-3xl font-bold text-balance">
        {id.paused}
      </h1>
      <p className="text-lg text-pretty">{t.paused}</p>
    </Centered>
  );
}

function Discussion({ state }: { state: GameState }) {
  return (
    <Centered>
      <h1 role="status" className="text-3xl font-bold text-balance">
        {state.prompt}
      </h1>
      {state.question!.text && <p className="text-lg text-pretty">{state.question!.text}</p>}
      <OwnAnswer state={state} label={t.firstAnswer} />
      {state.revote_scoring && <p className="text-pretty text-mute">{id.revoteScoring[state.revote_scoring]}</p>}
    </Centered>
  );
}

function Result({ state }: { state: GameState }) {
  const me = state.me!;
  const reveal = state.reveal!;
  if (reveal.correct === null) {
    return (
      <Centered>
        <h1 role="status" className="text-3xl font-bold text-balance">
          {me.answer ? (me.answer.saved ? t.saved : t.saving) : t.missed}
        </h1>
        <p className="text-lg text-mute">{t.hiddenAnswer}</p>
      </Centered>
    );
  }
  const sureButWrong = me.answer && !me.right && state.levels && me.answer.level === state.levels.length - 1;
  const Icon = me.right ? Check : X;
  return (
    <section className="flex flex-1 flex-col gap-4 pt-4">
      <div role="status">
        <h1 className={cn('flex items-center gap-2 text-3xl font-bold', me.right ? 'text-good' : me.answer && 'text-bad')}>
          {me.answer && <Icon aria-hidden className="size-8" strokeWidth={3} />}
          {me.answer ? (me.right ? t.right : t.wrong) : t.missed}
        </h1>
        {state.warmup ? (
          <p className="mt-2 text-lg text-pretty">{t.wouldBe(gain(me.points!))}</p>
        ) : (
          <p className="mt-1 text-6xl font-bold tabular-nums">{gain(me.points!)}</p>
        )}
        {me.rounds && state.revote_scoring && (
          <p className="mt-2 text-pretty text-mute">
            {t.perRound(gain(me.rounds[0]), gain(me.rounds[1]))} {id.revoteScoring[state.revote_scoring]}
          </p>
        )}
        {sureButWrong && <p className="mt-3 text-lg text-pretty">{t.sureButWrong}</p>}
      </div>
      {me.answer && !me.right && <OwnAnswer state={state} label={t.yourAnswer} />}
      <div className="rounded-2xl bg-tile px-4 py-3.5">
        <p className="text-mute">{id.correct}</p>
        <Choice state={state} option={reveal.correct} className="mt-1 text-lg font-semibold" />
        {reveal.explanation && <p className="mt-3 text-pretty">{reveal.explanation}</p>}
      </div>
      {!state.warmup && (
        <dl className="mt-auto flex justify-between text-xl">
          <div>
            <dt className="text-base text-mute">{t.total}</dt>
            <dd className="font-semibold tabular-nums">{score(me.total)}</dd>
          </div>
          {me.rank !== null && (
            <div>
              <dt className="text-base text-mute">{t.rank}</dt>
              <dd className="font-semibold tabular-nums">{t.rankOf(me.rank, me.of)}</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
