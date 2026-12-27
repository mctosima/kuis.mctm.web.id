// Talking to the server about something that is saved by itself: questions or settings.
import { call, type Problem } from '../../api';
import type { Answer } from './autosave.ts';
import { isContent, isLost } from './copy.ts';

/** Trying again helps only after the host has done something. */
export const refusedHost = ['quiz_changed', 'quiz_not_found', 'login_required', 'not_host', 'not_teacher'];

/** A browser lets only small requests outlive their page: 64 KB together. */
const outlives = (body: object) => new Blob([JSON.stringify(body)]).size < 60_000;

/** A dead connection must not look like a slow server forever. closing: the page may disappear before the answer. */
export const inTime = <T,>(path: string, method?: Parameters<typeof call>[1], body?: object, closing?: boolean) =>
  call<T>(path, method, body, { keepalive: closing && body && outlives(body), signal: AbortSignal.timeout(30_000) });

/** What a failed save means for the next one. */
export function refusal(problem: Problem): Answer {
  if (isContent(problem)) return { kind: 'refused', reason: problem.kind, edit: true };
  if (refusedHost.includes(problem.kind)) return { kind: 'refused', reason: problem.kind };
  return { kind: 'lost', reason: isLost(problem) ? problem.kind : 'failed' };
}
