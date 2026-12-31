import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent } from 'react';
import { cn } from '../shared';

interface Look {
  primary?: boolean;
  danger?: boolean;
}
type Props = Look & ButtonHTMLAttributes<HTMLButtonElement>;

// In rem units, so it grows with the projector.
const look = ({ primary, danger }: Look, className?: string) =>
  cn(
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 font-semibold whitespace-nowrap',
    'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
    primary && 'bg-accent text-on-accent hover:bg-accent/85',
    danger && 'bg-bad text-surface hover:bg-bad/85',
    !primary && !danger && 'hover:bg-bar',
    className,
  );

/** "Kuis saya". */
export const listAddress = '/host?daftar';
export const settingsAddress = (quiz: number | string) => `/host?atur=${encodeURIComponent(quiz)}`;

export const adminAddress = '/admin';

/** Without a number, the list of all finished games. */
export const reportAddress = (game?: number) => (game === undefined ? '/host?laporan' : `/host?laporan=${game}`);

/** Goes on with the newest game of this browser, and takes it over from the window that is running it. */
export const resumeAddress = '/host?lanjut';

/** Goes to another page, and looks like a button. */
export function HostLink({ primary, danger, className, ...rest }: Look & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={look({ primary, danger }, className)} {...rest} />;
}

export function HostButton({ primary, danger, className, onClick, ...rest }: Props) {
  const click = (event: MouseEvent<HTMLButtonElement>) => {
    // After a mouse click, give the space bar back to the main button.
    if (event.detail > 0) event.currentTarget.blur();
    onClick?.(event);
  };
  return <button type="button" onClick={click} className={look({ primary, danger }, className)} {...rest} />;
}
