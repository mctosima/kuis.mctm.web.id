// Mirrors server/internal/game/view.go.

export type Phase = 'lobby' | 'question' | 'closed' | 'discussion' | 'revote' | 'result' | 'finished' | 'paused';

export interface Level {
  label: string;
  correct: number;
  wrong: number;
  range: { from: number; to: number; best: boolean };
}

/** How a quiz asks for the ID number of a player. */
export interface StudentIdRequest {
  required: boolean;
  label: string;
  hint: string;
  /** In characters. */
  max: number;
}

export interface Question {
  text: string;
  /** Its address. Missing without one, when images are off, and from an older server. */
  image?: string;
  options: string[];
  letters: boolean;
  multiplier: number;
}

export interface RecapEntry {
  number: number;
  text: string;
  image?: string;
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
  /** Rises each time the server accepts a window for this game. An older server does not send it. */
  claim?: number;
  locked: boolean;
  players: Seat[];
  answered: number;
  can_discuss: boolean;
  suggest_discuss: boolean;
  add_time_step: number;
  auto_advance: boolean;
  last: boolean;
  /** Of the next question, to load it early. */
  next_image?: string;
  distributions?: number[][];
  leaderboard?: ScoreRow[];
  podium?: ScoreRow[];
  key?: RecapEntry[];
  /** On the final screen, the number of its report. Missing without a database, and from an older server. */
  report?: number;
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

export interface ChangedSetting {
  label: string;
  value?: string;
  on?: boolean;
  number?: number;
  unit?: string;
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
  /** What differs from the defaults, with its value when that takes only a few words. */
  changed: ChangedSetting[];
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
  /** Of the whole quiz, only to take along in a copy. */
  settings?: Record<string, unknown>;
  issues: Issue[];
  limits: { questions: number; text: number; option: number; explanation: number };
  types: Record<string, { min: number; max: number }>;
  /** Missing from an older server. A stored value that cannot be used counts as its default. */
  phone?: PhoneRules;
  /** The account that owns the quiz; 0 without login. */
  host?: number;
  /** Missing when images are off, and from an older server. An image is at url and its key; bytes and side are the most that it may have. */
  images?: { bytes: number; side: number; url: string };
}

/** One setting, as in server/internal/settings/defaults.json. The settings screen knows nothing else about it. */
export interface Definition {
  key: string;
  group: string;
  /** Shown first, outside "Lanjutan". */
  common?: boolean;
  type: string;
  label: string;
  help?: string;
  unit?: string;
  min?: number;
  max?: number;
  min_items?: number;
  max_items?: number;
  max_label?: number;
  /** Of a text. */
  may_be_empty?: boolean;
  values?: { value: string; label: string }[];
  /** The name of null, when that is allowed. */
  null_label?: string;
  /** The first number to offer when the default is null. */
  start?: number;
  /** Without one of these values of that setting, this one does nothing. */
  needs?: { key: string; in: unknown[] };
  warn?: { when: unknown; text: string };
  default: unknown;
}

/** Why a value is not stored. */
export interface SettingProblem {
  code: string;
  setting: string;
  /** Both start at 1. */
  level?: number;
  option?: number;
  field?: 'label' | 'correct' | 'wrong';
  /** The key of the setting that it does not go together with. */
  other?: string;
}

/** A host's own set of settings. A quiz gets a copy of it. */
export interface OwnPreset {
  id: number;
  name: string;
  /** What differs from the defaults. */
  values: Record<string, unknown>;
  /** New, empty quizzes start with it. */
  for_new: boolean;
}

export interface PresetList {
  builtin: { key: string; label: string; help: string; values: Record<string, unknown> }[];
  /** The oldest first. */
  own: OwnPreset[];
  own_max: number;
  name_max: number;
}

/** One finished game in the list of reports. */
export interface ReportEntry {
  id: number;
  title: string;
  opened_at: string;
  players: number;
}

export interface ReportList {
  /** Without one there are never any reports. */
  database: boolean;
  /** The newest first. */
  reports: ReportEntry[];
  more: boolean;
}

export interface QuestionReport {
  /** As shown in the game. */
  number: number;
  text: string;
  image?: string;
  options: string[];
  /** Index into options, like the counts of a round. */
  correct: number;
  multiplier: number;
  /** The class never got to see the correct answer, so the page hides it until the teacher asks. */
  secret: boolean;
  /** Two after a revote. percent: correct, of those who answered. */
  rounds: { counts: number[]; answered: number; percent: number }[];
}

export interface PlayerReport {
  name: string;
  student_id?: string;
  /** Questions, by the round in grade_round. */
  correct: number;
  /** Questions without any answer. */
  blank: number;
  points: number;
  /** One text per question, with one sign per round: + correct, x wrong, - no answer. */
  marks: string[];
}

/** Only for the teacher of a finished game: correct answers, names, and ID numbers. */
export interface Report {
  id: number;
  title: string;
  opened_at: string;
  changed: ChangedSetting[];
  /** What the host called the ID number. Missing when the game did not ask for one. */
  id_label?: string;
  grade_round: 'first' | 'last' | 'best';
  warmup: boolean;
  /** Questions in the quiz, without the warm-up. Only those whose result was shown are in the report. */
  total: number;
  letters: boolean;
  /** Answers or players may be missing, because they were not stored. */
  incomplete: boolean;
  questions: QuestionReport[];
  players: PlayerReport[];
}

/** What the server says about the settings after every save. */
export interface SettingsState {
  revision: string;
  problems: SettingProblem[];
  advice: { setting: string; code: string; level?: number; options?: number }[];
  /** Of the confidence levels that are stored. */
  ranges: Level['range'][];
}

/** Only for the settings screen: the warm-up question contains its answer. */
export interface SettingsPage extends SettingsState, Pick<QuizContent, 'limits' | 'types'> {
  title: string;
  /** The number of the account that owns the quiz; 0 without login. */
  host: number;
  /** What differs from the defaults. */
  values: Record<string, unknown>;
  groups: { key: string; label: string }[];
  settings: Definition[];
}

/** A request to host, as the account itself sees it. */
export interface HostRequest {
  open: boolean;
  request: AskedToHost;
  /** When the account can ask again, or null when there is nothing to wait for. */
  again_at: string | null;
  answer_max: number;
  mail: boolean;
}

export interface AskedToHost {
  /** Missing when it never asked. */
  status?: 'waiting' | 'approved' | 'refused' | 'revoked';
  name: string;
  institution: string;
  asked_at?: string;
  decided_at?: string;
  version: number;
}

/** What only the admin sees. */
export interface Applicants {
  open: boolean;
  mail: boolean;
  accounts: Applicant[];
}

export interface Applicant extends AskedToHost {
  id: number;
  status: NonNullable<AskedToHost['status']>;
  email: string;
  google_name: string;
}
