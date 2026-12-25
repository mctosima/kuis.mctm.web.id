// When to save. Pure, so it can be tested without a browser or a clock.

/** Milliseconds. Every save replaces all questions of the quiz, so they are kept apart. */
export const pace = {
  /** After the last key. */
  pause: 2_000,
  /** Between the starts of two saves, however often a field is left. */
  apart: 5_000,
  /** The longest that someone who never stops typing goes unsaved. */
  longest: 15_000,
  /** After a failed attempt. The last one repeats. */
  retries: [5_000, 10_000, 20_000, 40_000, 60_000],
};

export interface Situation {
  dirty: boolean;
  saving: boolean;
  /** Waiting would not help: the host has to do something first. */
  stopped: boolean;
  /** How many attempts in a row got no answer. */
  failures: number;
  lastEdit: number;
  /** The first edit that is not saved. */
  firstEdit: number;
  /** A field or question was left after the last edit. */
  left: boolean;
  lastStart: number;
  lastFailure: number;
}

/** How long to wait from now, or null to not save at all. */
export function nextSave(s: Situation, now: number): number | null {
  if (!s.dirty || s.saving || s.stopped) return null;
  if (s.failures > 0) return Math.max(0, s.lastFailure + pace.retries[Math.min(s.failures, pace.retries.length) - 1] - now);
  const wanted = s.left ? now : Math.min(s.lastEdit + pace.pause, s.firstEdit + pace.longest);
  return Math.max(0, Math.max(wanted, s.lastStart + pace.apart) - now);
}
