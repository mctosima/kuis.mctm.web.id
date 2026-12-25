// "Simpan sebagai kuis baru" on the settings screen: the questions of the quiz with the settings on the page, made in one request.
import type { Problem } from '../../api.ts';
import type { QuizEntry, SettingsPage } from '../../types.ts';
import { type Call, maker } from '../editor/copy.ts';
import type { Values } from './settings.ts';

export interface SettingsCopy {
  id: number;
  title: string;
  /** 0 when the quiz was deleted, and its questions with it. */
  questions: number;
  state: SettingsPage;
}

/** Returns a function that does it once, or again after it failed. */
export function settingsCopier(call: Call): (title: string, source: number, settings: Values) => Promise<SettingsCopy> {
  const make = maker(call);
  let made: QuizEntry | null = null;
  const add = (title: string, settings: Values, from?: number) =>
    make(title, { from, settings }, (quiz, all) => quiz.questions === (all.find((q) => q.id === from)?.questions ?? quiz.questions));
  return async (title, source, settings) => {
    made ??= await add(title, settings, source).catch((p: Problem) => {
      if (p.kind !== 'quiz_not_found') throw p;
      return add(title, settings);
    });
    const { id, title: name, questions } = made;
    try {
      const state = await call<SettingsPage>(`/api/quizzes/${id}/settings`);
      made = null;
      return { id, title: name, questions, state };
    } catch (p) {
      if ((p as Problem).kind === 'quiz_not_found') made = null; // deleted in another window
      throw p;
    }
  };
}
