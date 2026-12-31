import type { InputHTMLAttributes } from 'react';

/** Put it in a label, so that the text beside it can be tapped too. */
export function Switch(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'className'>) {
  return (
    <input
      {...props}
      type="checkbox"
      role="switch"
      className="relative h-8 w-14 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-mute bg-surface before:absolute before:top-1 before:left-1 before:size-5 before:rounded-full before:bg-mute checked:border-accent checked:bg-accent checked:before:left-7 checked:before:bg-on-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
    />
  );
}
