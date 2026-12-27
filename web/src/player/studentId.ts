import type { StudentIdRequest } from '../types.ts';

/** The server's cleaning (`visible` in server/internal/game/hub.go): no invisible characters, and no spaces that do not matter. */
export function visible(typed: string): string {
  return typed.replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S}\p{White_Space}]/gu, '').split(/\p{White_Space}+/u).filter(Boolean).join(' ');
}

/** What the server would refuse, so the player hears it at once. The server decides. */
export function studentIdProblem(typed: string, { required, max }: Pick<StudentIdRequest, 'required' | 'max'>): string | null {
  const text = visible(typed);
  if (required && !text) return 'student_id_missing';
  return [...text].length > max ? 'student_id_too_long' : null;
}

/** The refusals that ask the same player for another name. After any other one, the next name may be someone else's. */
export const NAME_ERRORS = ['name_invalid', 'name_taken'];

/** Far more than any ID number, and far less than the largest message the server reads (`maxMessage` in server/socket.go). */
const MOST = 200;

/**
 * What to send with the name and code, or undefined to let the server ask. An ID number is only for the quiz that asked for it
 * and for the player who typed it, so another name gets it only when the server asked for that name.
 * draft: what stood in the field when the player went back to change something, or null.
 */
export function studentIdAgain(
  next: { code: string; name: string },
  last: { code: string; name?: string } | null,
  error: string | null,
  draft: string | null,
  sent: string | undefined,
): string | undefined {
  if (next.code !== last?.code) return undefined;
  if (draft !== null) {
    const text = visible(draft);
    return text && [...text].length <= MOST ? text : undefined;
  }
  return next.name === last.name || (error !== null && NAME_ERRORS.includes(error)) ? sent : undefined;
}
