import { X, ZoomIn, ZoomOut } from 'lucide-react';
import { type CSSProperties, type ReactNode, use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HostButton } from '../host/HostButton';
import { Modal } from '../host/Modal';
import { cn, Lost } from '../shared';
import { id } from '../strings';

const t = id.image;
/** How long to wait before trying again by itself, in milliseconds. After that the player is asked. */
const WAITS = [1000, 3000, 8000];

interface Props {
  src: string;
  className?: string;
  style?: CSSProperties;
  /** Only once it is nearly on the screen. */
  lazy?: boolean;
  onSize?: (ratio: number) => void;
}

/**
 * An image that tries again when it does not load, because a class on one Wi-Fi asks for it at the same moment. Give it src as its key. Behind it, it is
 * white, also in dark mode, because a drawing without a background mostly has dark lines.
 */
export function Picture({ src, className, style, lazy, onSize, children }: Props & { children?: (image: ReactNode) => ReactNode }) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const again = () => {
    setTries((n) => n + 1);
    setFailed(false);
  };
  const wait = failed ? WAITS[tries] : undefined;
  useEffect(() => {
    if (wait === undefined) return;
    const timer = setTimeout(again, wait);
    return () => clearTimeout(timer);
  }, [wait]);

  if (failed) {
    return wait !== undefined ? null : (
      <button type="button" onClick={again} className="min-h-11 rounded-xl bg-tile px-4 py-3 text-left text-base font-medium text-pretty text-accent hover:bg-tile/70">
        {t.failed}
      </button>
    );
  }
  const image = (
    <img
      key={tries}
      src={src}
      alt={id.questionImage}
      loading={lazy ? 'lazy' : undefined}
      onError={() => setFailed(true)}
      onLoad={({ currentTarget: e }) => onSize?.(e.naturalWidth / e.naturalHeight)}
      className={cn('rounded-xl bg-white text-cactus', className)}
      style={style}
    />
  );
  return children ? children(image) : image;
}

let takenAway = -Infinity;
/** Whether an enlarged image closed a moment ago without the player asking, because the game went on. A tap meant for the image must not answer. */
export const justTakenAway = () => performance.now() - takenAway < 600;

/** A tap shows it as large as the screen. The space is there before the image is, so nothing moves under a finger when it arrives. className sets the height. */
export function ZoomImage({ src, className, lazy, clock }: { src: string; className: string; lazy?: boolean; clock?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const viewing = useRef(false);
  const view = (next: boolean) => {
    viewing.current = next;
    setOpen(next);
  };
  // Not useEffect: the answers are already on the screen when it cleans up.
  useLayoutEffect(
    () => () => {
      if (viewing.current) takenAway = performance.now();
    },
    [],
  );
  return (
    <div className={cn('flex items-center', className)}>
      <Picture src={src} lazy={lazy} className="max-h-full max-w-[calc(100%-2.5rem)]">
        {(image) => (
          <button type="button" aria-label={t.enlarge} aria-haspopup="dialog" onClick={() => view(true)} className="flex h-full max-w-full items-center gap-2 rounded-xl">
            {image}
            {/* Beside it, because it could cover what the question is about. */}
            <ZoomIn aria-hidden className="size-8 shrink-0 rounded-full bg-tile p-1.5 text-accent" />
          </button>
        )}
      </Picture>
      {open && <Viewer src={src} clock={clock} onClose={() => view(false)} />}
    </div>
  );
}

const LARGE = 2.5;
const MOST = 5;

/** The whole screen. Two fingers or a tap make it larger, and then one finger moves it. */
function Viewer({ src, clock, onClose }: { src: string; clock?: ReactNode; onClose: () => void }) {
  const lost = use(Lost);
  const [zoom, setZoom] = useState(1);
  const [ratio, setRatio] = useState<number | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const area = useRef<HTMLDivElement>(null);
  /** The point of the image, from 0 to 1, that stays at this place of the screen. */
  const held = useRef<{ x: number; y: number; at: { x: number; y: number } } | null>(null);
  const image = () => area.current!.querySelector('img')?.getBoundingClientRect();

  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const box = image();
    if (!box) return;
    const view = area.current!.getBoundingClientRect();
    at ??= { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    held.current = { x: (at.x - box.x) / box.width, y: (at.y - box.y) / box.height, at };
    setZoom(Math.min(MOST, Math.max(1, next)));
  };
  useLayoutEffect(() => {
    const box = image();
    if (!held.current || !box) return;
    const { x, y, at } = held.current;
    area.current!.scrollBy(box.x + x * box.width - at.x, box.y + y * box.height - at.y);
    held.current = null;
  }, [zoom]);

  useLayoutEffect(() => {
    const look = new ResizeObserver(([entry]) => setRoom({ width: entry.contentRect.width, height: entry.contentRect.height }));
    look.observe(area.current!);
    return () => look.disconnect();
  }, []);

  // By hand, because the browser would enlarge the whole page, and leave it like that when the image closes.
  const now = useRef({ zoom, zoomTo });
  useLayoutEffect(() => {
    now.current = { zoom, zoomTo };
  });
  useEffect(() => {
    const element = area.current!;
    let start: { apart: number; zoom: number } | null = null;
    const apart = ([a, b]: TouchList | Touch[]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const move = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        start = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      const [a, b] = event.touches;
      start ??= { apart: apart([a, b]), zoom: now.current.zoom };
      now.current.zoomTo((start.zoom * apart([a, b])) / start.apart, { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
    };
    const end = () => {
      start = null;
    };
    const options = { passive: false };
    element.addEventListener('touchstart', move, options);
    element.addEventListener('touchmove', move, options);
    element.addEventListener('touchend', end);
    element.addEventListener('touchcancel', end);
    return () => {
      element.removeEventListener('touchstart', move);
      element.removeEventListener('touchmove', move);
      element.removeEventListener('touchend', end);
      element.removeEventListener('touchcancel', end);
    };
  }, []);

  const width = ratio === null ? undefined : Math.min(room.width, room.height * ratio) * zoom;
  const Zoom = zoom > 1 ? ZoomOut : ZoomIn;
  return (
    <Modal label={id.questionImage} full onClose={onClose}>
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-1 bg-bar px-2 pt-[env(safe-area-inset-top)]">
          <HostButton onClick={onClose} className="px-3! text-accent">
            <X aria-hidden className="size-5" /> {t.close}
          </HostButton>
          <HostButton onClick={() => zoomTo(zoom > 1 ? 1 : LARGE)} className="px-3! text-accent">
            <Zoom aria-hidden className="size-5" /> {zoom > 1 ? t.smaller : t.larger}
          </HostButton>
          <span className="ml-auto text-xl">{clock}</span>
        </div>
        {/* The banner of the page is behind this. */}
        <div role="status">{lost && <p className="bg-ink px-4 py-2 text-center text-surface">{id.reconnecting}</p>}</div>
        <div
          ref={area}
          role="group"
          aria-label={id.questionImage}
          tabIndex={0}
          onClick={(event) => event.target instanceof HTMLImageElement && zoomTo(zoom > 1 ? 1 : LARGE, { x: event.clientX, y: event.clientY })}
          className="min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto overscroll-contain [scrollbar-width:none]"
        >
          <div className="flex min-h-full w-max min-w-full items-center justify-center">
            <Picture src={src} onSize={setRatio} className={cn('max-w-none rounded-none!', zoom > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in')} style={{ width, visibility: width ? undefined : 'hidden' }} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
