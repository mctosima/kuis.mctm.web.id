// What the question editor and the quiz settings share.
import { ChevronLeft } from 'lucide-react';
import { type MouseEvent, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { offlineText, type Problem } from '../../api';
import { Desert } from '../../Desert';
import { cn } from '../../shared';
import { id } from '../../strings';
import { HostButton, listAddress } from '../HostButton';
import { Hidden } from '../hidden.ts';
import { Modal } from '../Modal';
import type { Autosave } from './autosave.ts';

const t = id.editor;

export const link = 'inline-flex min-h-11 items-center gap-1 rounded-lg pr-2 text-lg font-semibold whitespace-nowrap text-accent';

/** Beside the board it stays in view. On a phone it ends the page, so that no text comes to stand in front of a cactus. list: only bits of the cacti would show between its boards. */
export const Scene = ({ list }: { list?: boolean }) => (
  <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-72 overflow-hidden md:fixed md:inset-0 md:h-auto flat:hidden">
    <Desert sun={420} className={cn('absolute inset-x-0 bottom-0 h-36 w-full md:h-[30vh]', list && 'md:[&_.stroke-cactus]:hidden')} />
  </div>
);

/**
 * Focuses the first of these that is on the page, once React has drawn it. A host who went to another field in the meantime, possible on a busy device,
 * stays there: otherwise what they type ends up in the wrong field.
 */
export const later = (...ids: string[]) => {
  const before = document.activeElement;
  setTimeout(() => {
    const now = document.activeElement;
    if (now !== before && now?.matches('input, textarea, select')) return;
    const found = ids.map((one) => document.getElementById(one)).find((e) => e?.checkVisibility());
    found?.focus({ preventScroll: found.id === 'undo' });
  });
};

/** While the quiz is loading, or when that failed. failed: what to say when the server has a problem. */
export function Opening({ problem, failed, onRetry }: { problem: Problem | null; failed: string; onRetry: () => void }) {
  const titles: Partial<Record<Problem['kind'], string>> = {
    quiz_not_found: id.quizzes.missing, login_required: id.login.ended, not_host: id.login.notHost, not_teacher: id.host.notTeacher, failed,
  };
  const again = problem?.kind === 'login_required' || problem?.kind === 'not_host';
  return (
    <div className="relative isolate min-h-dvh bg-sky">
      <Scene />
      <header className="sky-ink mx-auto flex min-h-16 max-w-[90rem] items-center px-4 md:px-6">
        <a href={listAddress} className={cn(link, '-ml-1.5 hover:underline')}>
          <ChevronLeft aria-hidden className="size-6 shrink-0" /> {t.back}
        </a>
      </header>
      <main className="sky-ink mx-auto max-w-[90rem] px-4 pt-10 pb-60 md:px-6 md:pt-20">
        {problem ? (
          <>
            <h1 role="alert" className="max-w-[26ch] text-4xl font-bold text-balance">
              {titles[problem.kind] ?? offlineText}
            </h1>
            {problem.kind !== 'quiz_not_found' && problem.kind !== 'not_teacher' && (
              <HostButton primary onClick={again ? () => location.reload() : onRetry} className="mt-8 min-h-14 px-8 text-xl">
                {again ? id.login.again : id.host.retry}
              </HostButton>
            )}
          </>
        ) : (
          <p role="status" className="text-xl">
            {id.loading}
          </p>
        )}
      </main>
    </div>
  );
}

/**
 * Saves the last change before the page is left with one of its links. unsaved: something on the page is not stored.
 * refused: how many things on the page failed for good. One more while leaving keeps the page open, or nobody would see it.
 */
export function useLeaving(auto: Autosave, unsaved: boolean, refused = 0) {
  const [to, setTo] = useState<string | null>(null);
  const known = useRef(0); // how many had failed when the teacher chose to leave
  const go = useCallback(
    (address: string) => {
      auto.sleep(false); // also when the host leaves the last change behind
      location.assign(address);
    },
    [auto],
  );
  useEffect(() => {
    if (to === null) return;
    if (refused > known.current) setTo(null);
    else if (!unsaved) go(to);
  }, [to, unsaved, refused, go]);
  // The browser's back button can show this page exactly as it was left.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setTo(null);
      auto.wake();
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [auto]);

  // The same account is logged in again, so what stopped a save meanwhile is solved.
  const hidden = useContext(Hidden);
  useEffect(() => {
    const { failures, stop } = auto.status;
    if (!hidden && (failures > 0 || stop === 'login_required' || stop === 'not_host')) auto.retry();
  }, [hidden, auto]);

  return {
    leaving: to !== null,
    stay: () => setTo(null),
    leaveNow: () => go(to ?? listAddress),
    /** For a link to this address. */
    link: (address: string) => ({
      href: address,
      onClick: (e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // opens beside this page
        e.preventDefault();
        if (!unsaved) return go(address);
        known.current = refused;
        setTo(address);
        auto.hurry(false);
      },
    }),
  };
}

export function LeaveDialog({ onStay, onLeave, title = t.leaveTitle, body = t.leaveBody, action = t.leave }: { onStay: () => void; onLeave: () => void; title?: string; body?: string; action?: string }) {
  return (
    <Modal label={title} alert onClose={onStay}>
      <h2 className="text-2xl font-bold text-balance">{title}</h2>
      <p className="mt-2 text-lg text-pretty">{body}</p>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
        <HostButton primary onClick={onStay}>
          {t.stay}
        </HostButton>
        <HostButton onClick={onLeave} className="text-bad">
          {action}
        </HostButton>
      </div>
    </Modal>
  );
}
