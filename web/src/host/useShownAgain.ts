import { useEffect } from 'react';

/** The browser's back button can show a page exactly as it was left, for example with a quiz that was edited since then. */
export function useShownAgain(load: () => void) {
  useEffect(() => {
    const show = (e: PageTransitionEvent) => e.persisted && load();
    window.addEventListener('pageshow', show);
    return () => window.removeEventListener('pageshow', show);
  }, [load]);
}
