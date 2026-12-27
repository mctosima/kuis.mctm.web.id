// "Simpan sebagai kuis baru": three requests, any of which can fail. Trying again continues where it stopped, so it never makes a second quiz.
import type { Problem } from '../../api.ts';
import { id } from '../../strings.ts';
import type { QuizContent, QuizEntry, QuizList } from '../../types.ts';

export type Call = <T>(path: string, method?: 'GET' | 'POST' | 'PUT', body?: object) => Promise<T>;

export interface Copy extends Pick<QuizContent, 'phone' | 'host' | 'images'> {
  id: number;
  title: string;
  revision: string;
  /** What is stored in it, which can be older than what is on the page. */
  content: string;
  /** The images that are not in it, one for every question that had one, because the account that is logged in now does not have them. */
  leftOut: string[];
}

/** The answer did not come, so the request may have worked. */
export const isLost = ({ kind }: Problem) => ['offline', 'failed'].includes(kind);

/** The server refuses the questions themselves, so they can never have been stored. */
export const isContent = ({ kind }: Problem) => ['questions_invalid', 'question_limit', 'quiz_too_large', 'bad_request'].includes(kind);

/** Returns a function that makes one quiz, also when an answer got lost and it is asked again. fits: whether a quiz from the list can be the one that was made. */
export function maker(call: Call): (title: string, more: object, fits: (quiz: QuizEntry, all: QuizEntry[]) => boolean) => Promise<QuizEntry> {
  /** The quizzes from before, while nobody knows whether the new one was made. */
  let before: Set<number> | null = null;
  return async (title, more, fits) => {
    const { quizzes, title_max } = await call<QuizList>('/api/quizzes');
    const name = [...id.quizzes.copyTitle(title)].slice(0, title_max).join('').trim();
    const known = before;
    const found = known && quizzes.find((q) => !known.has(q.id) && q.title === name && fits(q, quizzes));
    if (found) {
      before = null;
      return found;
    }
    before ??= new Set(quizzes.map((q) => q.id));
    try {
      const made = await call<QuizEntry>('/api/quizzes', 'POST', { ...more, title: name });
      before = null;
      return made;
    } catch (p) {
      if (!isLost(p as Problem)) before = null;
      throw p;
    }
  };
}

/** Where the settings of the copy come from: the quiz itself, or what the page got with its questions when that quiz is gone. */
export interface Source {
  id: number;
  settings?: Record<string, unknown>;
}

/** The questions without the images that the server refuses, or null when it refuses something else. */
function withoutImages(sent: string, { issues }: Problem) {
  const refused = new Set(issues?.filter((i) => i.code === 'image_unknown').map((i) => i.question));
  if (!refused.size) return null;
  const leftOut: string[] = [];
  const questions = (JSON.parse(sent) as { image: string }[]).map((q, i) => {
    if (!refused.has(i + 1)) return q;
    const { image, ...rest } = q;
    leftOut.push(image);
    return rest;
  });
  return { sent: JSON.stringify(questions), leftOut };
}

/** Returns a function that does it once, or again after it failed. The empty quiz is made with its settings, so a copy with questions is always whole. */
export function copier(call: Call): (title: string, content: string, source: Source) => Promise<Copy> {
  const make = maker(call);
  let made: ({ id: number; title: string; revision?: string; sent?: string; leftOut?: string[]; unsure?: boolean } & Pick<QuizContent, 'phone' | 'host' | 'images'>) | null = null;

  const run = async (title: string, content: string, source: Source): Promise<Copy> => {
    const again = made !== null;
    try {
      made ??= await make(title, { settings_from: source.id, settings: source.settings }, (q) => q.questions === 0);
      made = { ...made };
      const path = `/api/quizzes/${made.id}/questions`;
      if (made.revision === undefined) ({ revision: made.revision, phone: made.phone, host: made.host, images: made.images } = await call<QuizContent>(path));
      // A save without an answer may have worked, so exactly the same goes again. The editor saves the rest later.
      made.sent ??= content;
      const put = ({ revision, sent }: { revision?: string; sent?: string }) => call<{ revision: string }>(path, 'PUT', { revision, questions: JSON.parse(sent!) });
      const { revision } = await put(made).catch((p) => {
        const rest = withoutImages(made!.sent!, p);
        if (!rest) throw p;
        made = { ...made!, ...rest, unsure: undefined };
        return put(made);
      });
      const copy = { id: made.id, title: made.title, revision, content: made.sent, leftOut: made.leftOut ?? [], phone: made.phone, host: made.host, images: made.images };
      made = null;
      return copy;
    } catch (p) {
      const problem = p as Problem;
      if (made?.sent !== undefined) {
        if (isLost(problem)) made.unsure = true;
        // Refused, so it is not stored, unless an earlier attempt without an answer did store it.
        else if (!made.unsure || isContent(problem)) made.sent = made.leftOut = made.unsure = undefined;
      }
      if (made && ['quiz_not_found', 'quiz_changed'].includes(problem.kind)) {
        made = null; // the new quiz was deleted or used in another window
        if (again) return run(title, content, source);
      }
      throw p;
    }
  };
  return run;
}
