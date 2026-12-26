import type { StudentIdRequest } from '../types.ts';

/** What the server would refuse, so the player hears it at once. The server decides. */
export function studentIdProblem(typed: string, { required, max }: Pick<StudentIdRequest, 'required' | 'max'>): string | null {
  const text = typed.trim().replace(/\s+/g, ' ');
  if (required && !text) return 'student_id_missing';
  return [...text].length > max ? 'student_id_too_long' : null;
}

/**
 * What to send with a changed name or code, or undefined to let the server ask. An ID number is only for the quiz that asked for it.
 * draft: what stood in the field when the player went back, or null.
 */
export function studentIdAgain(code: string, lastCode: string | undefined, draft: string | null, sent: string | undefined): string | undefined {
  if (code !== lastCode) return undefined;
  return draft === null ? sent : draft.trim() || undefined;
}
