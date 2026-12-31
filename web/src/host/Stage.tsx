import { Check } from 'lucide-react';
import { useState } from 'react';
import { Desert } from '../Desert';
import { Hat } from '../Logo';
import { Picture } from '../player/Picture';
import { parse, width } from '../rich/parse.ts';
import { RichText } from '../rich/RichText';
import { Clock, cn, Letter, wearsHat } from '../shared';
import { gain, id, score } from '../strings';
import type { GameState, ScoreRow } from '../types';

const t = id.host;

/** Everything between the lobby and the final screen, as seen by the class. */
export function Stage({ state, deadline }: { state: GameState; deadline: number | null }) {
  const host = state.host!;
  const question = state.question!;
  const { phase } = state;
  const answering = phase === 'question' || phase === 'revote';
  const present = host.players.filter((p) => p.connected || p.answered).length;
  const discussing = phase === 'discussion';
  // Where the options need the full width, the image goes next to the question instead of next to them.
  const above = Boolean(question.image && (host.leaderboard || (discussing && question.options.length > 4)));
  const title = <QuestionTitle text={question.text} level={discussing ? 2 : 1} small={discussing || phase === 'result' || Boolean(host.distributions || question.image)} narrow={above} />;

  return (
    <>
      <header className="flex items-start justify-between gap-8 text-2xl max-md:flex-wrap max-md:gap-x-6 max-md:gap-y-1">
        <p className="pt-2">
          {state.warmup ? id.warmupNote : id.questionOf(state.number, state.total)}
          {phase === 'revote' && `, ${id.revoteTag.toLowerCase()}`}
          {!state.warmup && question.multiplier !== 1 && (
            <strong className="ml-4 font-semibold text-accent">{id.multiplier(question.multiplier)}</strong>
          )}
        </p>
        {answering && (
          <p className="flex items-baseline gap-10 max-md:w-full max-md:justify-between max-md:gap-4">
            <span>
              <strong className="text-4xl font-semibold tabular-nums">
                {host.answered}/{present}
              </strong>{' '}
              {t.answered}
            </span>
            <Clock deadline={deadline} className="-mr-[0.3em] text-right text-6xl max-md:text-5xl" />
          </p>
        )}
        {phase === 'closed' && <p className="pt-2">{t.closed}</p>}
      </header>

      {discussing && (
        <section className="mt-[2vh] flex items-center justify-between gap-10 max-md:flex-wrap max-md:gap-4">
          <div>
            <h1 role="status" className="text-5xl font-bold text-balance">
              {state.prompt}
            </h1>
            {state.revote_scoring && <p className="mt-3 text-xl text-mute">{id.revoteScoring[state.revote_scoring]}</p>}
          </div>
          <Clock deadline={deadline} done={t.timeUp} className="-mr-[0.3em] text-8xl max-md:-ml-[0.3em] max-md:text-6xl" />
        </section>
      )}

      <div className={cn('grid flex-1 content-center gap-x-[4vw] py-[2vh]', host.leaderboard && 'grid-cols-[minmax(0,2fr)_minmax(0,1fr)]')}>
        <section className="min-w-0">
          {question.image && above ? (
            <>
              <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-center gap-x-[3vw] gap-y-4 max-md:grid-cols-1">
                {title}
                <Figure key={question.image} src={question.image} className={crowded(question.options) ? 'h-[14vh] max-md:h-[22vh]' : 'h-[22vh]'} />
              </div>
              <Options state={state} />
            </>
          ) : question.image ? (
            <>
              {title}
              <div className={cn('mt-[3vh] grid gap-x-[3vw] gap-y-4 max-md:grid-cols-1', crowded(question.options) ? 'items-start' : 'items-center', host.distributions ? 'grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : 'grid-cols-2')}>
                <Figure key={question.image} src={question.image} className={host.distributions || discussing ? 'h-[38vh] max-md:h-[28vh]' : 'h-[52vh] max-md:h-[28vh]'} />
                <Options state={state} beside />
              </div>
            </>
          ) : (
            <>
              {title}
              <Options state={state} />
            </>
          )}
          {phase === 'closed' && host.suggest_discuss && <p role="status" className="mt-6 text-2xl font-semibold text-accent">{t.split}</p>}
          {phase === 'revote' && state.revote_scoring && <p className="mt-6 text-xl text-mute">{id.revoteScoring[state.revote_scoring]}</p>}
          {state.warmup && answering && state.levels && <WarmupGuide state={state} />}
          {phase === 'result' && state.reveal!.correct === null && <p className="mt-6 text-2xl">{t.hiddenAnswer}</p>}
          {state.reveal?.explanation && (
            <p className="mt-5 max-w-[60ch] text-2xl break-words text-pretty">
              <RichText text={state.reveal.explanation} />
            </p>
          )}
        </section>
        {host.leaderboard && <Leaderboard rows={host.leaderboard} />}
      </div>
    </>
  );
}

function QuestionTitle({ text, level, small, narrow }: { text: string; level: 1 | 2; small: boolean; narrow: boolean }) {
  const Tag = level === 1 ? 'h1' : 'h2';
  const parts = parse(text);
  const long = width(parts);
  const lines = parts.reduce((sum, p) => sum + (p.kind === 'code' && p.block ? p.code.split('\n').length : 0), 0); // code needs its room
  const size = lines > 6 || (narrow && long > 70) ? 'text-3xl' : small || lines || long > 140 ? 'text-4xl' : long > 70 ? 'text-5xl' : 'text-6xl';
  return <Tag className={cn('font-bold break-words text-balance', size)}>
      {/* key: a formula was made to fit for the other size. */}
      <RichText key={size} text={text} />
    </Tag>;
}

/** As large as its place allows, also when the image itself is small. */
function Figure({ src, className }: { src: string; className: string }) {
  const [ratio, setRatio] = useState<number | null>(null);
  return (
    <div className={cn('flex min-w-0 items-center justify-center [container-type:size]', className)}>
      <Picture src={src} onSize={setRatio} className="max-h-full max-w-full" style={ratio === null ? undefined : { width: `min(100cqw, ${100 * ratio}cqh)` }} />
    </div>
  );
}

function WarmupGuide({ state }: { state: GameState }) {
  return (
    <dl className="mt-[4vh] grid grid-flow-col justify-between gap-8 text-xl max-md:grid-flow-row max-md:gap-4">
      {state.levels!.map((level) => (
        <div key={level.label} className="max-w-[26ch] min-w-0 break-words max-md:max-w-none">
          <dt className="text-2xl font-semibold">
            {level.label}{' '}
            <span className="tabular-nums">
              {gain(level.correct)}/{gain(level.wrong)}
            </span>
          </dt>
          <dd className="mt-1 text-pretty text-mute">{id.range(level)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An image takes room from the options, so many or long ones are set smaller. */
const crowded = (options: string[]) => options.length > 4 || options.some((text) => width(parse(text)) > 50);

/** beside: next to the image. */
function Options({ state, beside }: { state: GameState; beside?: boolean }) {
  const { options, letters } = state.question!;
  const rounds = state.host!.distributions;
  const correct = state.reveal?.correct ?? null;
  const tight = Boolean(state.question!.image && crowded(options));
  const small = Boolean(rounds || tight || (beside && state.phase === 'discussion'));
  return (
    <>
      <ul className={cn('grid', !beside && 'mt-[3vh]', tight ? 'gap-2' : small ? 'gap-2.5' : 'gap-4', !rounds && !beside && 'grid-cols-2')}>
        {options.map((text, i) => (
          <li
            key={i}
            className={cn(
              'flex min-w-0 items-center gap-5 rounded-2xl bg-tile px-6',
              tight ? cn('min-h-14 py-1', rounds ? 'text-xl' : 'text-2xl') : small ? 'min-h-[4.5rem] py-1.5 text-2xl' : beside ? 'min-h-[4.5rem] py-2 text-3xl' : 'min-h-[5.5rem] py-4 text-4xl',
              correct === i && 'ring-4 ring-good',
            )}
          >
            {letters && <Letter option={i} />}
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 break-words">
              {/* As wide as there is room, or a formula that was made smaller could not grow again. */}
              <span className="min-w-0 flex-auto">
                <RichText key={small ? 'small' : 'large'} text={text} />
              </span>
              {correct === i && (
                <span className="flex items-center gap-2 text-xl font-semibold text-good">
                  <Check aria-hidden className="size-6" strokeWidth={3} />
                  {id.correct}
                </span>
              )}
            </span>
            {rounds && <Bars rounds={rounds} option={i} correct={correct === i} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function Bars({ rounds, option, correct }: { rounds: number[][]; option: number; correct: boolean }) {
  const most = Math.max(1, ...rounds.flat());
  return (
    <div className="w-2/5 shrink-0 text-xl leading-tight">
      {rounds.map((counts, r) => {
        const latest = r === rounds.length - 1;
        return (
          <div key={r} className="flex items-center gap-3">
            {rounds.length > 1 && <span className="w-[5.5em] text-base text-mute">{r === 0 ? t.before : t.after}</span>}
            <div aria-hidden className="h-4 min-w-0 flex-1">
              <div
                className={cn('h-full rounded-r-md', latest ? (correct ? 'bg-good' : 'bg-mute') : 'bg-mute/45')}
                style={{ width: `${(100 * counts[option]) / most}%`, minWidth: 3 }}
              />
            </div>
            <span className="w-[2ch] text-right font-semibold tabular-nums">
              {counts[option]}
              <span className="sr-only"> {t.answers}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Leaderboard({ rows }: { rows: ScoreRow[] }) {
  return (
    <section className="min-w-0 self-center overflow-hidden rounded-3xl bg-tile">
      <div className="on-sky relative overflow-hidden bg-sky px-5 pt-4 pb-16 text-ink">
        <Desert sun={260} className="absolute inset-x-0 bottom-0 h-18 w-full" />
        <h2 className="relative text-2xl font-semibold">{t.leaderboard}</h2>
      </div>
      <ol className="divide-y divide-line px-5 pt-4">
        {rows.map((row) => (
          <li key={row.name} className="flex items-baseline gap-4 py-3 text-2xl">
            <span className="relative w-[2ch] text-mute tabular-nums">
              {row.rank}
              {wearsHat(row.rank, row.total) && <Hat className="absolute bottom-[1.2em] left-[0.3em] w-[1.5em] -translate-x-1/2" />}
            </span>
            <span className="min-w-0 flex-1 truncate font-semibold">{row.name}</span>
            <span className="text-right tabular-nums">
              {score(row.total)}
              <span className="block text-base text-mute">{gain(row.gained)}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
