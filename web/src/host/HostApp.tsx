import { lazy, useCallback, useEffect, useRef, useState } from 'react';
import { call } from '../api';
import { cn, LostBanner } from '../shared';
import { id } from '../strings';
import { saved, savedHere, useGame } from '../useGame';
import { ControlBar } from './ControlBar';
import { Finish } from './Finish';
import { HostButton, HostLink, listAddress, resumeAddress } from './HostButton';
import { Lobby } from './Lobby';
import { Login } from './Login';
import { Paused } from './Paused';
import { QuizList } from './QuizList';
import { Setup } from './Setup';
import { Stage } from './Stage';
import { useShownAgain } from './useShownAgain';

const Editor = lazy(() => import('./editor/Editor'));
const Settings = lazy(() => import('./settings/Settings'));

const KEY = 'kuis:host';
/** The quiz in the address, /host?kuis=12. Without one, the page shows the list. Links load the page again, so it never changes. */
const quiz = new URLSearchParams(location.search).get('kuis');
/** The quiz whose questions are edited, /host?edit=12. */
const edit = location.pathname === '/host' ? new URLSearchParams(location.search).get('edit') : null;
/** The quiz whose settings are changed, /host?atur=12. */
const adjust = location.pathname === '/host' ? new URLSearchParams(location.search).get('atur') : null;

export interface Room {
  type: 'host';
  code: string;
  token: string;
  joinUrl: string;
}

/** The room is kept with the page in the window's history, so a reload and the back button find it again. */
const ofWindow = {
  get: () => ((history.state as Room | null)?.type === 'host' ? (history.state as Room) : null),
  set: (room: Room | null, address?: string) => history.replaceState(room, '', address),
};

/**
 * Who has a game. Each time the server accepts a window, that window writes a new claim for the game, for itself and for the whole browser. A window
 * goes straight into its game only while both are equal: after a reload, a lost connection, or the back button. Otherwise another window has
 * the game now, and only the teacher can move it, with take().
 */
const claimKey = (room: Room) => `${KEY}:${room.code}`;
const claim = (room: Room) => {
  savedHere.set(claimKey(room), Math.random().toString(36).slice(2));
  saved.set(claimKey(room), savedHere.get(claimKey(room))); // nothing when the window cannot keep it, so it never locks itself out
};
const mine = (room: Room) => {
  const newest = saved.get<string>(claimKey(room));
  return newest === null || newest === savedHere.get(claimKey(room));
};

/** The teacher chose this window for the game: it opens a new one, or adopts the claim of the window that has it. */
const take = (room: Room | null, address?: string) => {
  if (room) savedHere.set(claimKey(room), saved.get(claimKey(room)));
  ofWindow.set(room, address);
};

/** KEY holds the newest game that can go on. The start pages of all windows offer it. */
const stopOffering = (room: Room) => {
  if (saved.get<Room>(KEY)?.code === room.code) saved.set(KEY, null); // it may be another game by now
};
const forget = (room: Room) => {
  stopOffering(room);
  saved.set(claimKey(room), null);
  savedHere.set(claimKey(room), null);
  ofWindow.set(null);
};

// The teacher chose to go on with the game that was offered.
if (location.pathname + location.search === resumeAddress) take(saved.get<Room>(KEY), '/host');

/** The editor and the settings come first, so opening them never takes over a game that is running in another window. */
export default function HostApp() {
  if (edit === null && adjust === null) return <Host />;
  return (
    <Login plain>
      {edit !== null ? <Editor quiz={edit} /> : <Settings quiz={adjust!} />}
    </Login>
  );
}

function Host() {
  const [room, setRoom] = useState<Room | null>(ofWindow.get);
  const offered = useRef<Room | null>(null);
  const { state, deadline, joinUrl, lost, stopped: last, send } = useGame(room, undefined, {
    mine: () => mine(room!),
    onState: ({ phase }, first) => {
      if (first) claim(room!);
      if (phase === 'finished') stopOffering(room!); // the claim stays, so this window can load its final screen again
      else if (offered.current !== room) saved.set(KEY, room); // once, because after a lost connection a newer game may be offered
      offered.current = room;
    },
  });
  const stopped = last?.hello === room ? last : null; // not the end of the room before this one

  const gone = stopped !== null && stopped.reason !== 'replaced' && state?.phase !== 'finished';

  useEffect(() => {
    if (gone) forget(room!);
  }, [gone, room]);

  /** Opens a new game, or takes this one back. */
  const enter = (next: Room) => {
    take(next);
    setRoom({ ...next });
  };
  const leave = () => {
    forget(room!);
    location.assign('/host');
  };

  if (stopped?.reason === 'replaced') {
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 className="text-4xl font-bold text-balance">{id.errors.replaced}</h1>
        <div className="flex flex-wrap gap-3">
          <HostButton primary onClick={() => enter(room!)}>
            {id.reopen}
          </HostButton>
          <HostLink href={listAddress} className="text-accent">
            {id.quizzes.title}
          </HostLink>
        </div>
      </main>
    );
  }
  if (!room || gone) {
    return (
      <Login>
        <Start onOpen={enter} />
      </Login>
    );
  }
  if (!state?.host) {
    return (
      <main className="flex min-h-dvh items-center justify-center text-2xl text-mute">
        <LostBanner show={lost} />
        <p role="status">{id.loading}</p>
      </main>
    );
  }
  const scene = state.phase === 'lobby' || state.phase === 'finished'; // these fill the screen up to its edges
  return (
    <div data-game className="flex min-h-dvh flex-col">
      <LostBanner show={lost} />
      <main className={cn('flex flex-1 flex-col', !scene && 'px-[4vw] pt-[3vh] pb-24 max-md:pb-56')}>
        {state.phase === 'lobby' ? (
          <Lobby state={state} joinUrl={joinUrl ?? room.joinUrl} />
        ) : state.phase === 'finished' ? (
          <Finish state={state} />
        ) : state.phase === 'paused' ? (
          <Paused state={state} />
        ) : (
          <Stage state={state} deadline={deadline} />
        )}
      </main>
      <ControlBar state={state} send={send} onNew={leave} />
    </div>
  );
}

function Start({ onOpen }: { onOpen: (room: Room) => void }) {
  /** Whether this browser has a game that can go on; null until the server has answered. */
  const [running, setRunning] = useState<boolean | null>(null);
  const check = useCallback(async () => {
    const room = saved.get<Room>(KEY);
    if (room) {
      const ask = { code: room.code, token: room.token };
      const answer = await call<{ running: boolean }>('/api/games/check', 'POST', ask, { signal: AbortSignal.timeout(4_000) }).catch(() => null);
      if (answer?.running === false) stopOffering(room); // without an answer it may still be running
    }
    setRunning(saved.get<Room>(KEY) !== null);
  }, []);
  useEffect(() => void check(), [check]);
  useShownAgain(check);
  return quiz === null ? <QuizList running={running === true} /> : <Setup quiz={quiz} running={running} onOpen={onOpen} />;
}
