import { useMemo } from 'react';
import { encode } from 'uqr';
import { cn } from '../shared';
import { id, spacedCode } from '../strings';
import type { GameState } from '../types';

const t = id.host;

function QrCode({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = encode(text, { border: 2 });
    let d = '';
    qr.data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { size: qr.size, path: d };
  }, [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={t.scan} shapeRendering="crispEdges" className="size-full">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function Lobby({ state, joinUrl }: { state: GameState; joinUrl: string }) {
  const { players } = state.host!;
  return (
    <div className="grid flex-1 grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-center gap-[5vw]">
      <section className="aspect-square max-h-[70vh] w-full max-w-[70vh] justify-self-center overflow-hidden rounded-3xl bg-white p-[1.5vw]">
        <QrCode text={`${joinUrl}/?kode=${state.code}`} />
      </section>
      <section className="min-w-0">
        <h1 className="text-2xl font-semibold text-balance">{state.title}</h1>
        <p className="mt-6 text-xl text-mute">{t.joinAt}</p>
        <p className="text-4xl font-semibold break-all" translate="no">
          {joinUrl.replace('http://', '').replace('https://', '')}
        </p>
        <p className="mt-6 text-xl text-mute">{t.joinCode}</p>
        <p className="text-8xl font-bold whitespace-nowrap tabular-nums">{spacedCode(state.code)}</p>
        <h2 className="mt-8 text-2xl font-semibold" aria-live="polite">
          {t.joined(players.length)}
        </h2>
        {players.length === 0 ? (
          <p className="mt-2 text-xl text-mute">{t.nobody}</p>
        ) : (
          <ul className="mt-3 flex max-h-[24vh] flex-wrap gap-x-6 gap-y-1 overflow-y-auto text-2xl">
            {players.map((p) => (
              <li key={p.id} className={cn('max-w-full truncate', !p.connected && 'text-mute line-through')}>
                {p.name}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
