/** Something that is downloaded when it is first needed. Until then, and when that fails, get() is null and the page shows the source text instead. */
export interface Lazy<T> {
  get(): T | null;
  start(): void;
  subscribe(changed: () => void): () => void;
  /** When it arrived, in the time of performance.now(). */
  arrived(): number;
}

/** After these the browser tells when it makes sense to try again: online, or back in view. */
const RETRY_MS = [2000, 5000, 15_000, 30_000];

export function lazy<T>(load: () => Promise<T>, retry = RETRY_MS): Lazy<T> {
  let value: T | null = null;
  let busy = false;
  let tries = 0;
  let at = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const again = () => {
    if (value === null && !busy && !globalThis.document?.hidden) attempt();
  };
  const attempt = () => {
    clearTimeout(timer);
    busy = true;
    load().then(
      (loaded) => {
        value = loaded;
        at = performance.now();
        globalThis.window?.removeEventListener('online', again);
        globalThis.document?.removeEventListener('visibilitychange', again);
        for (const changed of listeners) changed();
      },
      () => {
        busy = false;
        const wait = retry[tries++];
        if (wait !== undefined) timer = setTimeout(again, wait);
      },
    );
  };

  let started = false;
  return {
    get: () => value,
    arrived: () => at,
    start() {
      if (started) return;
      started = true;
      globalThis.window?.addEventListener('online', again);
      globalThis.document?.addEventListener('visibilitychange', again);
      attempt();
    },
    subscribe(changed) {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}
