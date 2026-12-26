/** A game that this browser opened, with the token that controls it. */
export interface Room {
  type: 'host';
  code: string;
  token: string;
  joinUrl: string;
}

/** How many a browser remembers. More than one teacher can use it, and each may have a game that still runs. */
export const MAX_ROOMS = 5;

const isRoom = (value: unknown): value is Room => (value as Room | null)?.type === 'host';

/** What the browser has kept: a list, or the single room of an older version. */
export const readRooms = (kept: unknown): Room[] => (Array.isArray(kept) ? kept : [kept]).filter(isRoom);

export const without = (rooms: Room[], { code }: Room) => rooms.filter((r) => r.code !== code);

/** The teacher chose this one, so it is offered before all others. */
export const chooseRoom = (rooms: Room[], room: Room) => [room, ...without(rooms, room)].slice(0, MAX_ROOMS);

/** This one runs in some window, but was not chosen now: it keeps its place, or comes last. */
export const keepRoom = (rooms: Room[], room: Room) =>
  rooms.some((r) => r.code === room.code) ? rooms : [...rooms.slice(0, MAX_ROOMS - 1), room];

/** What the server says about a room: it can go on, it is another account's, it is over, or nothing (null). */
export type Verdict = 'running' | 'other' | 'over' | null;

/**
 * Finds the room to offer: the first that can go on, or that the server says nothing about. read gives the rooms as they are now,
 * because other windows change them in the meantime.
 */
export async function findRoom(read: () => Room[], ask: (room: Room) => Promise<Verdict>, drop: (room: Room) => void): Promise<Room | null> {
  const asked = new Set<string>();
  for (;;) {
    const room = read().find((r) => !asked.has(r.code));
    if (!room) return null;
    asked.add(room.code);
    const verdict = await ask(room);
    if (verdict === 'over') drop(room);
    else if (verdict !== 'other' && read().some((r) => r.code === room.code)) return room;
  }
}
