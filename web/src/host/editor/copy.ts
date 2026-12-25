// "Simpan sebagai kuis baru": three requests, any of which can fail. Trying again continues where it stopped, so it never makes a second quiz.
import type { Problem } from '../../api.ts';
import { id } from '../../strings.ts';
import type { QuizContent, QuizEntry, QuizList } from '../../types.ts';

export type Call = <T>(path: string, method?: 'GET' | 'POST' | 'PUT', body?: object) => Promise<T>;

export interface Copy {
  id: number;
  title: string;
  revision: string;
  /** What is stored in it, which can be older than what is on the page. */
  content: string;
}

/** The answer did not come, so the request may have worked. */
export const isLost = ({ kind }: Problem) => ['offline', 'failed'].includes(kind);

/** Returns a function that does it once, or again after it failed. */
export function copier(call: Call): (title: string, content: string) => Promise<Copy> {
  /** The quizzes from before, while nobody knows whether the new one was made. */
  let before: Set<number> | null = null;
  let made: { id: number; title: string; revision?: string; sent?: string } | null = null;

  const make = async (title: string) => {
    const { quizzes, title_max } = await call<QuizList>('/api/quizzes');
    const name = [...id.quizzes.copyTitle(title)].slice(0, title_max).join('').trim();
    const known = before;
    const found = known && quizzes.find((q) => !known.has(q.id) && q.title === name && q.questions === 0);
    if (found) return found;
    before ??= new Set(quizzes.map((q) => q.id));
    try {
      return await call<QuizEntry>('/api/quizzes', 'POST', { title: name });
    } catch (p) {
      if (!isLost(p as Problem)) before = null;
      throw p;
    }
  };

  const run = async (title: string, content: string): Promise<Copy> => {
    const again = made !== null;
    try {
      made ??= await make(title);
      before = null;
      made = { ...made };
      const path = `/api/quizzes/${made.id}/questions`;
      made.revision ??= (await call<QuizContent>(path)).revision;
      // A save without an answer may have worked, so exactly the same goes again. The editor saves the rest later.
      made.sent ??= content;
      const { revision } = await call<{ revision: string }>(path, 'PUT', { revision: made.revision, questions: JSON.parse(made.sent) });
      const copy = { id: made.id, title: made.title, revision, content: made.sent };
      made = null;
      return copy;
    } catch (p) {
      const problem = p as Problem;
      if (made && !isLost(problem)) made.sent = undefined; // refused, so it is not stored
      if (made && ['quiz_not_found', 'quiz_changed'].includes(problem.kind)) {
        made = null; // the new quiz was deleted or used in another window
        if (again) return run(title, content);
      }
      throw p;
    }
  };
  return run;
}
