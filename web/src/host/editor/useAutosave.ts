import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import type { Autosave } from './autosave.ts';

/** Keeps `auto` up to date with the page, and with what the browser does with the page. */
export function useAutosave(auto: Autosave, content: string, blocked: boolean) {
  const status = useSyncExternalStore(auto.subscribe, () => auto.status);

  useLayoutEffect(() => auto.edit(content, blocked), [auto, content, blocked]);
  useEffect(() => {
    auto.wake();
    return () => auto.sleep(true);
  }, [auto]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => auto.awake && auto.status.dirty && e.preventDefault();
    // A phone may never come back to a page in the background.
    const hide = () => (document.hidden ? auto.hurry(true) : auto.shown());
    const online = () => auto.status.failures > 0 && auto.hurry(false);
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', hide);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', hide);
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('online', online);
    };
  }, [auto]);

  return status;
}
