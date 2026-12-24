import { Lock, LockOpen, Maximize, Users } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '../shared';
import { id } from '../strings';
import type { GameState, Seat } from '../types';
import { HostButton } from './HostButton';

const t = id.host;

interface Props {
  state: GameState;
  send: (message: object) => void;
  onNew: () => void;
}

/** The main button for each phase; the space bar presses it too. */
function mainAction(state: GameState): { type: string; label: string } | null {
  const host = state.host!;
  switch (state.phase) {
    case 'lobby':
      return { type: 'start', label: t.start };
    case 'question':
    case 'revote':
      return { type: 'close', label: t.close };
    case 'closed':
      return host.suggest_discuss ? { type: 'discuss', label: t.discuss } : { type: 'reveal', label: t.reveal };
    case 'discussion':
      return { type: 'revote', label: t.revote };
    case 'paused':
      return { type: 'resume', label: t.resume };
    case 'result':
      return { type: 'next', label: host.last ? t.finish : t.next };
    default:
      return null;
  }
}

const toggleFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.();
};

export function ControlBar({ state, send, onNew }: Props) {
  const host = state.host!;
  const [dialog, setDialog] = useState<'players' | 'end' | null>(null);
  const main = mainAction(state);
  const blocked = state.phase === 'lobby' && host.players.length === 0;
  const answering = state.phase === 'question' || state.phase === 'revote';
  const timed = state.remaining_ms !== null && (answering || state.phase === 'discussion');

  const keys = useRef<(event: KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    if (dialog || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const onControl = (event.target as HTMLElement).closest?.('button, a, input');
    if (event.code === 'Space' && !onControl) {
      event.preventDefault();
      if (main && !blocked) send({ type: main.type });
    } else if (event.key.toLowerCase() === 'd' && host.can_discuss) {
      send({ type: 'discuss' });
    } else if (event.key.toLowerCase() === 'f') {
      toggleFullscreen();
    }
  };
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  return (
    <>
      <nav aria-label={t.controls} className="fixed inset-x-0 bottom-0 z-40 flex justify-center pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="glass-bar flex items-center gap-1 rounded-full p-2 shadow-lg ring-1 ring-line">
          {state.phase === 'finished' ? (
            <HostButton primary onClick={onNew}>
              {t.again}
            </HostButton>
          ) : (
            <>
              <HostButton onClick={() => setDialog('end')} className="text-mute">
                {state.phase === 'lobby' ? t.closeRoom : t.end}
              </HostButton>
              <HostButton onClick={() => setDialog('players')}>
                <Users aria-hidden className="size-5" />
                {t.players}
              </HostButton>
              {state.phase === 'lobby' && (
                <HostButton onClick={() => send({ type: 'lock', locked: !host.locked })}>
                  {host.locked ? <LockOpen aria-hidden className="size-5" /> : <Lock aria-hidden className="size-5" />}
                  {host.locked ? t.unlock : t.lock}
                </HostButton>
              )}
              {timed && <HostButton onClick={() => send({ type: 'add_time' })}>{t.addTime(host.add_time_step)}</HostButton>}
              {state.warmup && state.phase !== 'paused' && <HostButton onClick={() => send({ type: 'skip_warmup' })}>{t.skipWarmup}</HostButton>}
              {state.phase === 'closed' && host.suggest_discuss && <HostButton onClick={() => send({ type: 'reveal' })}>{t.reveal}</HostButton>}
              {host.can_discuss && !host.suggest_discuss && <HostButton onClick={() => send({ type: 'discuss' })}>{t.discuss}</HostButton>}
              {main && (
                <HostButton
                  key={main.type}
                  primary
                  aria-disabled={blocked}
                  aria-keyshortcuts="Space"
                  title={blocked ? t.needPlayers : undefined}
                  onClick={() => !blocked && send({ type: main.type })}
                >
                  {main.label}
                  <kbd aria-hidden className="font-sans text-sm font-normal opacity-80">
                    {t.space}
                  </kbd>
                </HostButton>
              )}
            </>
          )}
          <HostButton onClick={toggleFullscreen} aria-label={t.fullscreen} title={t.fullscreen} className="px-3">
            <Maximize aria-hidden className="size-5" />
          </HostButton>
        </div>
      </nav>
      {dialog === 'players' && (
        <Players seats={host.players} answering={answering} onClose={() => setDialog(null)} onRemove={(player_id) => send({ type: 'kick', player_id })} />
      )}
      {dialog === 'end' && state.phase === 'lobby' && (
        <Confirm
          title={t.closeRoomTitle}
          body={t.closeRoomBody}
          action={t.closeRoom}
          onClose={() => setDialog(null)}
          onConfirm={() => {
            send({ type: 'end' });
            onNew(); // nothing was played, so there is no final screen to show
          }}
        />
      )}
      {dialog === 'end' && state.phase !== 'lobby' && (
        <Confirm title={t.endTitle} body={t.endBody} action={t.end} onClose={() => setDialog(null)} onConfirm={() => send({ type: 'end' })} />
      )}
    </>
  );
}

/** Native modal: the browser traps focus, closes on Escape and restores focus. */
function Modal({ label, alert, onClose, children }: { label: string; alert?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      role={alert ? 'alertdialog' : undefined}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className="m-auto w-[min(32rem,90vw)] overscroll-contain rounded-3xl bg-tile p-7 text-ink shadow-xl"
    >
      {children}
    </dialog>
  );
}

function Confirm({ title, body, action, onClose, onConfirm }: { title: string; body: string; action: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Modal label={title} alert onClose={onClose}>
      <h2 className="text-2xl font-bold break-words text-balance">{title}</h2>
      <p className="mt-2 text-lg text-pretty">{body}</p>
      <div className="mt-6 flex justify-end gap-2">
        <HostButton onClick={onClose}>{t.cancel}</HostButton>
        <HostButton
          danger
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {action}
        </HostButton>
      </div>
    </Modal>
  );
}

function Players({ seats, answering, onClose, onRemove }: { seats: Seat[]; answering: boolean; onClose: () => void; onRemove: (id: string) => void }) {
  const [removing, setRemoving] = useState<Seat | null>(null);
  return (
    <Modal label={t.players} onClose={onClose}>
      <h2 className="text-2xl font-bold">{t.joined(seats.length)}</h2>
      {seats.length === 0 && <p className="mt-2 text-lg text-mute">{t.nobody}</p>}
      <ul className="mt-4 max-h-[55vh] divide-y divide-line overflow-y-auto overscroll-contain">
        {seats.map((seat) => (
          <li key={seat.id} className="flex items-center gap-4 py-2 text-lg">
            <span className="min-w-0 flex-1 truncate font-semibold">{seat.name}</span>
            <span className={cn(!seat.connected ? 'text-bad' : 'text-mute')}>
              {!seat.connected ? t.away : answering && seat.answered ? t.hasAnswered : t.connected}
            </span>
            <HostButton onClick={() => setRemoving(seat)} className="text-bad" aria-label={`${t.remove} ${seat.name}`}>
              {t.remove}
            </HostButton>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex justify-end">
        <HostButton onClick={onClose}>{t.closeDialog}</HostButton>
      </div>
      {removing && (
        <Confirm
          title={t.removeTitle(removing.name)}
          body={t.removeBody}
          action={t.remove}
          onClose={() => setRemoving(null)}
          onConfirm={() => onRemove(removing.id)}
        />
      )}
    </Modal>
  );
}
