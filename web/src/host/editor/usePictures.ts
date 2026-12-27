import { useEffect, useRef, useState } from 'react';
import { call, type Problem } from '../../api';
import type { ImageRules } from '../../types';
import { shrink } from './picture.ts';

/** What happens to the new image of one question. The one it already has stays until the new one is stored. */
export type Work = { problem: Problem | null };

interface Job {
  file: Blob;
  /** Made from the file, so trying again does not draw it again. */
  small?: Blob;
  stop: AbortController;
}

/** A dead connection must not look like a slow one forever. */
const LONGEST = 30_000;

/**
 * Sends the images that the teacher chooses, also while another question is open. key: of the question, in the editor.
 * host: whose quiz this is, so the server refuses the image when somebody else is logged in by now.
 */
export function usePictures(rules: ImageRules | undefined, host: number | undefined, onStored: (key: number, image: string) => void) {
  const [works, setWorks] = useState<ReadonlyMap<number, Work>>(new Map());
  /** Only the newest job of a question counts. */
  const jobs = useRef(new Map<number, Job>());
  const show = (key: number, work: Work | null) =>
    setWorks((all) => {
      const next = new Map(all);
      if (work) next.set(key, work);
      else next.delete(key);
      return next;
    });

  const run = async (key: number, job: Job) => {
    jobs.current.get(key)?.stop.abort();
    jobs.current.set(key, job);
    show(key, { problem: null });
    const current = () => jobs.current.get(key) === job;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!rules) throw { kind: 'images_off' } satisfies Problem;
      job.small ??= await shrink(job.file, rules);
      if (!current()) return;
      timer = setTimeout(() => job.stop.abort(), LONGEST);
      const stored = await call<{ key: string }>(`/api/images?host=${host ?? ''}`, 'POST', job.small, { signal: job.stop.signal });
      if (!current()) return;
      jobs.current.delete(key);
      show(key, null);
      onStored(key, stored.key);
    } catch (problem) {
      if (current()) show(key, { problem: problem as Problem });
    } finally {
      clearTimeout(timer);
    }
  };
  const cancel = (key: number) => {
    jobs.current.get(key)?.stop.abort();
    jobs.current.delete(key);
    show(key, null);
  };
  const cancelAll = () => [...jobs.current.keys()].forEach(cancel);
  useEffect(() => cancelAll, []);

  return {
    works,
    busy: [...works.values()].some((work) => !work.problem),
    add: (key: number, file: Blob) => void run(key, { file, stop: new AbortController() }),
    again: (key: number) => {
      const job = jobs.current.get(key);
      if (job) void run(key, { ...job, stop: new AbortController() });
    },
    /** Also takes away why it failed. */
    cancel,
    cancelAll,
  };
}
