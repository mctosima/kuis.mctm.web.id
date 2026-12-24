import type { ButtonHTMLAttributes, MouseEvent } from 'react';
import { cn } from '../shared';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  primary?: boolean;
  danger?: boolean;
}

/** Laptop button in rem units, so it grows with the projector. */
export function HostButton({ primary, danger, className, onClick, ...rest }: Props) {
  const click = (event: MouseEvent<HTMLButtonElement>) => {
    // After a mouse click, give the space bar back to the main button.
    if (event.detail > 0) event.currentTarget.blur();
    onClick?.(event);
  };
  return (
    <button
      type="button"
      onClick={click}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 py-2 font-semibold whitespace-nowrap',
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        primary && 'bg-accent text-on-accent hover:bg-accent/85',
        danger && 'bg-bad text-surface hover:bg-bad/85',
        !primary && !danger && 'hover:bg-bar',
        className,
      )}
      {...rest}
    />
  );
}
