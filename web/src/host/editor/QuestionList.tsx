import { GripVertical } from 'lucide-react';
import { type PointerEvent as Press, useEffect, useRef, useState } from 'react';
import { RichText } from '../../rich/RichText';
import { cn } from '../../shared';
import { id } from '../../strings';
import { Note } from './QuestionForm';
import { type Entry, problems, type Rules, summary } from './questions.ts';
import type { Upload } from './uploads.ts';

const t = id.editor;

interface Props {
  list: Entry[];
  rules: Rules;
  uploads: ReadonlyMap<number, Upload>;
  open: number | null;
  onOpen: (key: number) => void;
  onMove: (from: number, to: number) => void;
}

export function QuestionList({ list, rules, uploads, open, onOpen, onMove }: Props) {
  const rows = useRef<HTMLOListElement>(null);
  /** The question being dragged and the gap it would land in, 0 being above the first. */
  const [drag, setDrag] = useState<{ from: number; gap: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  /** Dragging is a shortcut for mouse and finger. The buttons "Naik" and "Turun" do the same for everyone. */
  const start = (event: Press, from: number) => {
    if (event.button !== 0 || stop.current) return; // a second finger does not start a second drag
    event.preventDefault();
    const mine = (e: PointerEvent) => e.pointerId === event.pointerId;
    let gap = from;
    setDrag({ from, gap });
    const at = (e: PointerEvent) => {
      if (!mine(e)) return;
      if (e.buttons === 0) return cancel(); // let go where the page could not see it
      const boxes = [...rows.current!.children].map((row) => row.getBoundingClientRect());
      gap = boxes.filter((box) => e.clientY > box.top + box.height / 2).length;
      setDrag({ from, gap });
      const edge = 70;
      const scroller = rows.current!.closest('[data-scroll]')!;
      const step = e.clientY > innerHeight - edge ? 14 : e.clientY < edge * 2 ? -14 : 0;
      if (step) (scroller.scrollHeight > scroller.clientHeight ? scroller : window).scrollBy(0, step);
    };
    const end = (move: boolean) => {
      stop.current?.();
      const to = gap > from ? gap - 1 : gap;
      if (move && to !== from) onMove(from, to);
    };
    const cancel = () => end(false);
    const up = (e: PointerEvent) => mine(e) && end(true);
    const lost = (e: PointerEvent) => mine(e) && cancel();
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && cancel();
    stop.current = () => {
      window.removeEventListener('pointermove', at);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', lost);
      window.removeEventListener('keydown', escape);
      stop.current = null;
      setDrag(null);
    };
    window.addEventListener('pointermove', at);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', lost);
    window.addEventListener('keydown', escape);
  };

  const line = 'after:absolute after:inset-x-3 after:z-10 after:h-1 after:rounded-full after:bg-ember';
  const moves = drag && drag.gap !== drag.from && drag.gap !== drag.from + 1;
  return (
    <ol ref={rows} className={cn('space-y-2.5', drag && 'select-none')}>
      {list.map((entry, i) => {
        const { q, key } = entry;
        const current = key === open;
        const wrong = summary(problems(entry, rules));
        return (
          <li
            key={key}
            className={cn(
              'plank night relative flex items-stretch',
              current && 'plank-open',
              drag?.from === i && 'opacity-50',
              moves && drag.gap === i && cn(line, 'after:-top-1.5'),
              moves && drag.gap === list.length && i === list.length - 1 && cn(line, 'after:-bottom-1.5'),
            )}
          >
            <button
              type="button"
              id={`row-${key}`}
              aria-current={current ? 'true' : undefined}
              onClick={() => onOpen(key)}
              className="relative flex min-h-14 min-w-0 flex-1 items-start gap-3 rounded-xl py-3 pl-3 text-left"
            >
              <span className="min-w-5 font-extrabold text-accent tabular-nums">
                <span className="sr-only">Soal </span>
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('rich-list line-clamp-2 break-words', !q.text.trim() && 'text-mute')}>{q.text.trim() ? <RichText compact text={q.text.trim()} /> : t.noText}</span>
                {wrong && !entry.fresh && (
                  <span className="mt-1 block">
                    <Note blocked={wrong.blocked}>{wrong.text}</Note>
                  </span>
                )}
                {uploads.get(key)?.failed && (
                  <span className="mt-1 block">
                    <Note blocked>{t.image.failed}</Note>
                  </span>
                )}
              </span>
            </button>
            <span
              aria-hidden
              title={t.drag}
              onPointerDown={(e) => start(e, i)}
              className={cn('relative flex w-11 shrink-0 touch-none items-center justify-center text-mute select-none', drag ? 'cursor-grabbing' : 'cursor-grab')}
            >
              <GripVertical className="size-5" />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
