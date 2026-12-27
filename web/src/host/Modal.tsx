import { type ReactNode, useContext, useLayoutEffect, useRef } from 'react';
import { cn } from '../shared';
import { id } from '../strings';
import { HostButton } from './HostButton';
import { Hidden } from './hidden.ts';

const t = id.host;

/** Native modal: the browser traps focus, closes on Escape and restores focus. full: covers the whole page. sheet: for more content, from the bottom edge on phones. */
export function Modal({ label, alert, full, sheet, onClose, children }: { label: string; alert?: boolean; full?: boolean; sheet?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const hidden = useContext(Hidden);
  // One that comes up while the page is hidden waits: it would take the keyboard and the mouse away from the screen in front of the page.
  useLayoutEffect(() => {
    if (!hidden && !ref.current!.open) ref.current!.showModal();
  }, [hidden]);
  // Not useEffect: it cleans up when the dialog has left the page, too late to restore focus.
  useLayoutEffect(() => {
    const dialog = ref.current!;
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
      onClose={(event) => {
        // The browser closes it on a second Escape without asking. Open it again and let the parent decide.
        event.stopPropagation();
        if (!ref.current || ref.current.open || hidden) return; // closed by the effect above, or not opened yet
        ref.current.showModal();
        onClose();
      }}
      className={cn(
        'overscroll-contain text-ink',
        full ? 'h-dvh max-h-none w-full max-w-none bg-surface'
        : sheet ? 'm-auto scroll-pt-20 max-h-[88dvh] w-full max-w-none bg-tile shadow-xl max-md:mb-0 max-md:rounded-t-3xl md:w-[40rem] md:rounded-3xl'
        : 'm-auto w-[min(32rem,90vw)] rounded-3xl bg-tile p-7 shadow-xl',
      )}
    >
      {children}
    </dialog>
  );
}

export function Confirm({ title, body, action, onClose, onConfirm }: { title: string; body: string; action: string; onClose: () => void; onConfirm: () => void }) {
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
