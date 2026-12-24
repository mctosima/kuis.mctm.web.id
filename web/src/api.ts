import { id } from './strings';

/** Where the Go server is. In a release it has its own address; otherwise it also serves this page. */
export const apiOrigin: string = import.meta.env.VITE_API_ORIGIN || location.origin;

export type Problem = {
  kind:
    | 'not_teacher' | 'quiz_invalid' | 'failed' | 'offline'
    | 'quiz_not_found' | 'quiz_limit' | 'title_invalid'
    | 'login_required' | 'not_host' | 'login_failed' | 'login_expired' | 'email_unverified' | 'wrong_address';
  detail?: string;
};

/** In a release the server is on the internet; otherwise it runs in a Terminal window on the teacher's laptop. */
export const offlineText = apiOrigin === location.origin ? id.host.offlineLocal : id.host.offline;

/** Calls the server as the logged-in teacher. Rejects with a Problem. */
export async function call<T>(path: string, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET', body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiOrigin + path, {
      method,
      credentials: 'include', // the server has its own address in a release
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw { kind: 'offline' } satisfies Problem;
  }
  const answer = await res.json().catch(() => ({ error: 'offline' }));
  if (!res.ok) throw { kind: answer.error, detail: answer.detail } as Problem;
  return answer;
}
