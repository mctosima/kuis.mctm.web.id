import { useEffect, useRef, useState } from 'react';
import { nextSave } from './autosave.ts';

export type Answer = 'saved' | 'offline' | 'conflict' | 'login';

/** Saves `content` by itself, one save at a time. `send` is the only part that is fake here. */
export function useAutosave(content: string, { start, blocked, send }: { start: { stored: string; stop?: Answer | null }; blocked: boolean; send: (content: string) => Promise<Answer> }) {
  const [stored, setStored] = useState(start.stored);
  const [saving, setSaving] = useState(false);
  const [stop, setStop] = useState<Answer | null>(start.stop === 'offline' ? null : (start.stop ?? null));
  const [failures, setFailures] = useState(start.stop === 'offline' ? 1 : 0);
  const [left, setLeft] = useState(false);
  const time = useRef({ lastEdit: 0, firstEdit: 0, lastStart: -1e9, lastFailure: performance.now() });
  /** Sent without an answer. It may have arrived, so exactly this goes first again; the server accepts a repeat. */
  const unsure = useRef<string | null>(null);
  const latest = useRef(content);
  const dirty = content !== stored;

  if (latest.current !== content) {
    latest.current = content;
    time.current.lastEdit = performance.now();
    if (!time.current.firstEdit) time.current.firstEdit = time.current.lastEdit;
  }

  const save = async () => {
    const sent = unsure.current ?? latest.current;
    time.current.lastStart = performance.now();
    setSaving(true);
    setLeft(false);
    const answer = await send(sent);
    setSaving(false);
    if (answer === 'offline') {
      unsure.current = sent;
      time.current.lastFailure = performance.now();
      setFailures((n) => n + 1);
      return;
    }
    setFailures(0);
    if (answer !== 'saved') return setStop(answer);
    unsure.current = null;
    setStored(sent);
    time.current.firstEdit = latest.current === sent ? 0 : performance.now();
  };

  useEffect(() => {
    const wait = nextSave({ ...time.current, dirty, saving, stopped: stop !== null || blocked, failures, left }, performance.now());
    if (wait === null) return;
    const timer = setTimeout(save, wait);
    return () => clearTimeout(timer);
  });

  return {
    stored, dirty, saving, stop, failures,
    /** Without waiting for a pause. */
    flush: () => dirty && setLeft(true),
    /** The host asks for it, or has solved what stopped it. */
    now: () => {
      if (saving) return;
      setStop(null);
      setFailures(0);
      time.current.lastStart = -1e9;
      setLeft(true);
    },
    /** The page shows something else that is already stored. */
    replace: (next: string) => {
      unsure.current = null;
      time.current.firstEdit = 0;
      setStop(null);
      setFailures(0);
      setStored(next);
    },
  };
}
