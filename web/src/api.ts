import { id } from './strings';
import type { Issue, SettingProblem } from './types';

/** Where the Go server is. In a release it has its own address; otherwise it also serves this page. */
export const apiOrigin: string = import.meta.env.VITE_API_ORIGIN || location.origin;

export type Problem = {
  kind:
    | 'not_teacher' | 'quiz_invalid' | 'failed' | 'offline'
    | 'quiz_not_found' | 'quiz_limit' | 'title_invalid' | 'quiz_unfinished'
    | 'quiz_changed' | 'questions_invalid' | 'question_limit' | 'quiz_too_large' | 'bad_request'
    | 'preset_not_found' | 'preset_limit' | 'preset_name_invalid' | 'preset_name_taken' | 'preset_invalid' | 'other_account'
    | 'image_type' | 'image_too_large' | 'image_dimensions' | 'image_limit' | 'image_storage_full' | 'images_off'
    | 'report_not_found' | 'report_saving' | 'report_broken'
    | 'requests_closed' | 'already_host' | 'request_waiting' | 'request_too_soon' | 'requests_full' | 'name_invalid' | 'institution_invalid'
    | 'account_not_found' | 'request_changed' | 'not_admin'
    | 'login_required' | 'not_host' | 'login_failed' | 'login_expired' | 'email_unverified' | 'wrong_address';
  detail?: string;
  /** What is wrong in which question, with quiz_unfinished and questions_invalid. */
  issues?: Issue[];
  /** Which settings cannot be used, with preset_invalid. */
  problems?: SettingProblem[];
};

/** In a release the server is on the internet; otherwise it runs in a Terminal window on the teacher's laptop. */
export const offlineText = apiOrigin === location.origin ? id.host.offlineLocal : id.host.offline;

/** Calls the server as the logged-in teacher. body: a file goes as it is, anything else as JSON. Rejects with a Problem. */
export async function call<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'GET', body?: object, options?: Pick<RequestInit, 'keepalive' | 'signal'>): Promise<T> {
  const json = body && !(body instanceof Blob);
  let res: Response;
  try {
    res = await fetch(apiOrigin + path, {
      ...options,
      method,
      credentials: 'include', // the server has its own address in a release
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
      body: json ? JSON.stringify(body) : (body as Blob | undefined),
    });
  } catch {
    throw { kind: 'offline' } satisfies Problem;
  }
  const answer = await res.json().catch(() => ({ error: 'offline' })); // cut off on the way, or not from the server
  if (!res.ok || answer.error) throw { kind: answer.error, detail: answer.detail, issues: answer.issues, problems: answer.problems } as Problem;
  return answer;
}
