import { createContext, useEffect, useState } from 'react';
import { id, letter } from './strings';

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** First place wears the hat, but only with points: before anyone scores, the whole class shares rank 1. */
export const wearsHat = (rank: number | null, total: number) => rank === 1 && total > 0;

/** Konsta's filled button is always white on one color; dark mode needs dark text on a light accent. */
export const accentFill = { fillTextIos: 'text-on-accent', fillBgIos: 'bg-accent active:bg-accent/85' };

/** The letter of an answer option, looking the same on the phone and the projector. It grows with the text around it. */
export function Letter({ option }: { option: number }) {
  return (
    <span className="inline-flex size-[1.6em] shrink-0 items-center justify-center rounded-[0.4em] bg-accent font-bold text-on-accent">{letter(option)}</span>
  );
}

export function Clock({ deadline, className, done }: { deadline: number | null; className?: string; done?: string }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (deadline === null) return;
    setNow(performance.now());
    const timer = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [deadline]);
  if (deadline === null) return null;
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  if (left === 0 && done) return <span role="status" className="text-3xl font-semibold">{done}</span>;
  return <ClockFace left={left} className={className} />;
}

/** left: in seconds. */
export function ClockFace({ left, className }: { left: number; className?: string }) {
  return (
    <span role="timer" aria-label={id.timeLeft} className={cn('rounded-[0.3em] px-[0.3em] font-semibold tabular-nums', left <= 5 ? 'bg-accent text-on-accent' : 'text-ink', className)}>
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  );
}

/** Whether the connection is lost, for what covers the banner. */
export const Lost = createContext(false);

export function LostBanner({ show }: { show: boolean }) {
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50 flex justify-center">
      {show && <p className="m-3 rounded-full bg-ink px-4 py-2 text-surface">{id.reconnecting}</p>}
    </div>
  );
}
