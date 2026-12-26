import { useEffect, useSyncExternalStore } from 'react';
import type { Highlight } from './code.ts';
import type { Language } from './languages.ts';
import { type Lazy, lazy } from './lazy.ts';
import { hasMath, parse } from './parse.ts';

export const math = lazy(async () => {
  const { definesCommand, fonts, render, renderCompact } = await import('./katex.ts');
  await fonts();
  return { definesCommand, render, renderCompact };
});

const shiki = lazy(() => import('./code.ts'));
const colors = new Map<Language, Lazy<Highlight>>();
export function highlighter(lang: Language): Lazy<Highlight> {
  if (!colors.has(lang)) colors.set(lang, lazy(async () => (await import('./code.ts')).load(lang)));
  return colors.get(lang)!;
}

/** What the server says about the quiz, from the waiting room on, so that nothing has to load while the clock runs. */
export function preload(uses: string[] | undefined) {
  if (uses?.includes('math')) math.start();
  if (uses?.includes('code')) shiki.start();
}

const never = () => () => {};

/** null until it is there. Nothing is loaded for null. */
export function useLazy<T>(item: Lazy<T> | null): T | null {
  useEffect(() => item?.start(), [item]);
  return useSyncExternalStore(item?.subscribe ?? never, () => item?.get() ?? null);
}

/** When formulas appear late, the answers move. A finger that was already on its way must not choose another one. */
export const justMoved = (texts: string[]) => performance.now() - math.arrived() < 600 && texts.some((text) => hasMath(parse(text)));
