// The images that are on their way, each for its own question. It knows no browser and no server, so it can be tested without them.

export interface Upload {
  /** Why it failed, or null while it runs. */
  failed: string | null;
  /** Does the same again, when that can help. */
  again?: () => void;
}

/** Solved once the teacher is logged in again. */
export const refusedAccount = ['login_required', 'not_host', 'other_account'];
/** Until something changes, trying again gives the same answer for every other problem. */
const passing = ['offline', 'failed', 'not_teacher', ...refusedAccount];

/** One per question, which is known by its key, because it can move or be deleted meanwhile. */
export class Uploads {
  #all: ReadonlyMap<number, Upload> = new Map();
  #listeners = new Set<() => void>();
  #land: (question: number, image: string) => void;

  /** land: gets the image of the newest upload of a question, never of one that was cancelled or replaced. */
  constructor(land: (question: number, image: string) => void) {
    this.#land = land;
  }

  get all() {
    return this.#all;
  }
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  #set(question: number, upload: Upload | null) {
    const next = new Map(this.#all);
    if (upload) next.set(question, upload);
    else next.delete(question);
    this.#all = next;
    for (const listener of this.#listeners) listener();
  }

  /** work: returns the key of the image, or rejects with a problem. */
  async start(question: number, work: () => Promise<string>) {
    const mine: Upload = { failed: null };
    this.#set(question, mine);
    const current = () => this.#all.get(question) === mine;
    try {
      const image = await work();
      if (!current()) return;
      this.#land(question, image); // first, so the image is never neither on its way nor on the page
      this.#set(question, null);
    } catch (problem) {
      if (!current()) return;
      const failed = (problem as { kind?: string }).kind ?? 'failed';
      this.#set(question, { failed, again: passing.includes(failed) ? () => void this.start(question, work) : undefined });
    }
  }

  /** The teacher is logged in again. */
  loggedIn() {
    for (const { failed, again } of this.#all.values()) if (failed && refusedAccount.includes(failed)) again?.();
  }

  cancel(question: number) {
    this.#set(question, null);
  }

  clear() {
    for (const question of this.#all.keys()) this.cancel(question);
  }
}
