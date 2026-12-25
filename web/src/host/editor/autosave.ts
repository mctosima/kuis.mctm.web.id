// When and what to save. It knows no browser and no server, so it can be tested without them.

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

export type Answer =
  | { kind: 'saved'; revision: string }
  /** No answer, or a server that cannot save now. The save may have worked all the same. */
  | { kind: 'lost'; reason: string }
  /** Trying again changes nothing until the host does something. `edit`: changing the quiz is enough. */
  | { kind: 'refused'; reason: string; edit?: boolean };

/** closing: the page may disappear before the answer. */
export type Send = (content: string, revision: string, closing: boolean) => Promise<Answer>;

export interface Status {
  dirty: boolean;
  saving: boolean;
  /** Why saving has stopped. */
  stop: string | null;
  failures: number;
  /** Why the last attempt was lost. */
  reason: string | null;
}

const NEVER = -1e9;

/** Saves the content by itself, one save at a time. */
export class Autosave {
  #send: Send;
  #now: () => number;
  #content: string;
  #blocked = false;
  #stored: string;
  #revision: string;
  /** Sent without an answer. It may have arrived, so exactly this goes first again; the server accepts a repeat. */
  #unsure: string | null = null;
  #saving = false;
  #stop: { reason: string; edit?: boolean } | null = null;
  #failures = 0;
  #reason: string | null = null;
  #left = false;
  /** The page may be gone soon, so nothing waits for a timer. */
  #closing = false;
  #lastEdit = 0;
  #firstEdit = 0;
  #lastStart = NEVER;
  #lastFailure = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #asleep = true;
  #listeners = new Set<() => void>();
  #status: Status;

  constructor(content: string, revision: string, send: Send, now: () => number = () => performance.now()) {
    this.#content = this.#stored = content;
    this.#revision = revision;
    this.#send = send;
    this.#now = now;
    this.#status = this.#look();
  }

  get status() {
    return this.#status;
  }
  /** False once the page is being left on purpose. */
  get awake() {
    return !this.#asleep;
  }
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  #look(): Status {
    // While an answer is missing, the server may have something else than the page, even when the page is back at the old text.
    const dirty = this.#content !== this.#stored || this.#saving || this.#unsure !== null;
    return { dirty, saving: this.#saving, stop: this.#stop?.reason ?? null, failures: this.#failures, reason: this.#reason };
  }

  /** After every change: tell the page and plan the next save. */
  #update() {
    const next = this.#look();
    if ((Object.keys(next) as (keyof Status)[]).some((key) => next[key] !== this.#status[key])) {
      this.#status = next;
      for (const listener of this.#listeners) listener();
    }
    clearTimeout(this.#timer);
    if (this.#asleep) return;
    const now = this.#now();
    const wait = nextSave(
      {
        dirty: next.dirty, saving: next.saving, stopped: this.#stop !== null || this.#blocked, failures: this.#failures,
        lastEdit: this.#lastEdit, firstEdit: this.#firstEdit, left: this.#left, lastStart: this.#lastStart, lastFailure: this.#lastFailure,
      },
      now,
    );
    if (wait !== null) this.#timer = setTimeout(() => void this.#save(this.#closing), wait);
  }

  async #save(closing: boolean) {
    clearTimeout(this.#timer);
    const sent = this.#unsure ?? this.#content;
    this.#lastStart = this.#now();
    this.#saving = true;
    this.#left = false;
    this.#update();
    const answer = await this.#send(sent, this.#revision, closing);
    this.#saving = false;
    if (answer.kind === 'lost') {
      this.#unsure = sent;
      this.#stop = null;
      this.#failures++;
      this.#reason = answer.reason;
      this.#lastFailure = this.#now();
    } else {
      this.#failures = 0;
      this.#reason = null;
      this.#stop = null;
      if (answer.kind === 'saved') {
        this.#unsure = null;
        this.#stored = sent;
        this.#revision = answer.revision;
        this.#firstEdit = this.#content === sent ? 0 : this.#now();
      } else {
        if (answer.edit) this.#unsure = null; // it can never have been stored
        // What was typed in the meantime may already be better.
        if (!answer.edit || this.#content === sent) this.#stop = answer;
      }
    }
    if (this.#closing && !this.#failures && !this.#stop && !this.#blocked && this.#look().dirty) return void this.#save(true);
    this.#update();
  }

  /** blocked: the content has something that the server never accepts. */
  edit(content: string, blocked: boolean) {
    if (content !== this.#content) {
      this.#content = content;
      this.#lastEdit = this.#now();
      this.#firstEdit ||= this.#lastEdit;
      if (this.#stop?.edit) this.#stop = null;
    }
    this.#blocked = blocked;
    this.#update();
  }

  /** A field was left. */
  leave() {
    if (!this.#status.dirty) return;
    this.#left = true;
    this.#update();
  }

  /** The page may be gone soon, so no waiting, not even after a failure. */
  hurry(closing: boolean) {
    if (this.#asleep) return;
    this.#closing ||= closing;
    if (!this.#status.dirty || this.#stop || this.#blocked) return;
    if (!this.#saving) return void this.#save(closing);
    this.#left = true; // right after the one that is on its way
    this.#lastStart = NEVER;
  }

  /** The page is in view again. */
  shown() {
    this.#closing = false;
  }

  /** The host asks for it, or says that what stopped it is solved. */
  retry() {
    if (this.#saving || !this.#status.dirty) return;
    if (!this.#blocked) return void this.#save(false);
    this.#stop = null; // now the page can say what else is in the way
    this.#update();
  }

  /** The page now belongs to something else that is stored. Without `content`, what is on the page stays, saved or not. */
  adopt(stored: string, revision: string, content = this.#content) {
    this.#stored = stored;
    this.#revision = revision;
    this.#content = content;
    this.#unsure = null;
    this.#stop = null;
    this.#failures = 0;
    this.#reason = null;
    this.#firstEdit = content === stored ? 0 : this.#now();
    this.#update();
  }

  wake() {
    this.#asleep = this.#closing = false;
    this.#update();
  }
  /** The editor is gone from the page. */
  sleep(save: boolean) {
    if (save) this.hurry(true);
    else this.#closing = false;
    this.#asleep = true;
    clearTimeout(this.#timer);
  }
}
