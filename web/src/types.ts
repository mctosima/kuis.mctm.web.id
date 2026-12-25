// Mirrors server/internal/game/view.go.

export type Phase = 'lobby' | 'question' | 'closed' | 'discussion' | 'revote' | 'result' | 'finished' | 'paused';

export interface Level {
  label: string;
  correct: number;
  wrong: number;
  range: { from: number; to: number; best: boolean };
}

export interface Question {
  text: string;
  options: string[];
  letters: boolean;
  multiplier: number;
}

export interface RecapEntry {
  number: number;
  text: string;
  answer: string;
  level: string;
  sure: boolean;
  correct: string;
  right: boolean | null;
  points: number | null;
}

export interface Me {
  name: string;
  total: number;
  rank: number | null;
  of: number;
  answer: { option: number; level: number; locked: boolean; saved: boolean } | null;
  points: number | null;
  right: boolean | null;
  rounds?: number[];
  recap?: RecapEntry[];
}

export interface Seat {
  id: string;
  name: string;
  connected: boolean;
  answered: boolean;
}

export interface ScoreRow {
  rank: number;
  name: string;
  total: number;
  gained: number;
}

export interface HostView {
  locked: boolean;
  players: Seat[];
  answered: number;
  can_discuss: boolean;
  suggest_discuss: boolean;
  add_time_step: number;
  auto_advance: boolean;
  last: boolean;
  distributions?: number[][];
  leaderboard?: ScoreRow[];
  podium?: ScoreRow[];
  key?: RecapEntry[];
}

export type RevoteScoring = 'half_half' | 'last' | 'first' | 'unscored';

export interface GameState {
  type: 'state';
  /** What the texts of this quiz need, 'math' or 'code'. Missing when nothing, and from an older server. */
  uses?: string[];
  code: string;
  title: string;
  phase: Phase;
  phase_id: number;
  warmup: boolean;
  number: number;
  total: number;
  round: number;
  remaining_ms: number | null;
  question?: Question;
  levels?: Level[];
  revote_scoring?: RevoteScoring;
  prompt?: string;
  reveal?: { correct: number | null; explanation: string };
  me?: Me;
  host?: HostView;
}

/** One line in "My quizzes". The quiz file of the server is the sample, with id 0. */
export interface QuizEntry {
  id: number;
  title: string;
  questions: number;
  /** How many questions still keep the quiz from being played. */
  unfinished: number;
}

export interface QuizList {
  quizzes: QuizEntry[];
  title_max: number;
  sample?: QuizEntry;
  sample_error?: string;
}

export interface QuizInfo {
  title: string;
  questions: number;
  levels: Level[];
  warmup: boolean;
  time_limit: number | null;
  discussion: boolean;
  revote_scoring: RevoteScoring;
  speed_bonus: number;
  /** What is wrong, without the answers. */
  issues: Issue[];
}

/** One problem in one question. All numbers start at 1. */
export interface Issue {
  question: number;
  /** A newer server may know codes that this page does not. */
  code: string;
  option?: number;
  setting?: string;
}

/** The rules of a quiz that change how a question looks on a phone. */
export interface PhoneRules {
  /** In seconds; null is no limit. */
  time_limit: number | null;
  multiplier: number;
  question_on_phone: boolean;
}

/** Only for the editor: it contains the correct answers. */
export interface QuizContent {
  title: string;
  questions: unknown[];
  revision: string;
  issues: Issue[];
  limits: { questions: number; text: number; option: number; explanation: number };
  types: Record<string, { min: number; max: number }>;
  /** Missing when the settings of the quiz have a mistake, and from an older server. */
  phone?: PhoneRules;
}
