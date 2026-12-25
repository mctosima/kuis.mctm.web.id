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

/** "Kuis saya". Unlike /host, it never takes over the game that is running in another window. */
export const listAddress = '/host?daftar';
export const settingsAddress = (quiz: number | string) => `/host?atur=${encodeURIComponent(quiz)}`;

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
