import type { ReactNode } from 'react';
import { Clock, ClockFace, cn, Letter } from '../shared';
import { id } from '../strings';

// What a player sees of an open question. The preview in the question editor is made of the same parts, so it cannot come to look different.

export const page = 'mx-auto flex max-w-md flex-col px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]';

/** still: a clock that stands still at this many seconds, instead of one that runs to the deadline. */
export function QuestionHeader({ children, multiplier, deadline, still }: { children: ReactNode; multiplier: number; deadline: number | null; still?: number | null }) {
  const clock = '-mr-[0.3em] text-2xl';
  return (
    <header className="flex min-h-9 items-center justify-between gap-3 text-mute">
      <p>
        {children}
        {multiplier !== 1 && <strong className="ml-2 font-semibold text-ink">{id.multiplier(multiplier)}</strong>}
      </p>
      {still != null ? <ClockFace left={still} className={clock} /> : <Clock deadline={deadline} className={clock} />}
    </header>
  );
}

/**
 * The space is there before the image is, so nothing moves under a finger when it arrives. Behind the image it is white, also in dark mode, because
 * a drawing without a background mostly has dark lines.
 */
export function QuestionImage({ src, className }: { src: string; className?: string }) {
  return (
    <div className={cn('flex h-52 items-center', className)}>
      <img src={src} alt={id.questionImage} className="max-h-full max-w-full rounded-xl bg-white text-cactus" />
    </div>
  );
}

/** lettersOnly: the question is only on the screen of the class. */
export function QuestionBody({ text, image, options, lettersOnly, onPick }: { text: ReactNode; image?: string; options: ReactNode[]; lettersOnly: boolean; onPick?: (option: number) => void }) {
  return (
    <section className="flex flex-1 flex-col">
      <h1 className="my-6 text-2xl font-bold break-words text-balance">{lettersOnly ? id.player.pickLetter : text}</h1>
      {image && !lettersOnly && <QuestionImage key={image} src={image} className="mb-6" />}
      <ul className={cn('mt-auto grid gap-3', lettersOnly ? 'grid-cols-2' : 'grid-cols-1')}>
        {options.map((option, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => onPick?.(i)}
              className={cn(
                'flex w-full items-center gap-4 rounded-2xl bg-tile px-4 py-3 text-left shadow-sm hover:bg-tile/70 active:bg-line',
                lettersOnly ? 'min-h-28 justify-center text-4xl' : 'min-h-16 text-lg',
              )}
            >
              <Letter option={i} />
              {!lettersOnly && <span className="min-w-0 flex-1 break-words">{option}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
