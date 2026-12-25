import { lazy, useEffect, useState } from 'react';
import { cn, LostBanner } from '../shared';
import { id } from '../strings';
import { saved, useGame } from '../useGame';
import { ControlBar } from './ControlBar';
import { Finish } from './Finish';
import { HostButton, resumeAddress } from './HostButton';
import { Lobby } from './Lobby';
import { Login } from './Login';
import { Paused } from './Paused';
import { QuizList } from './QuizList';
import { Setup } from './Setup';
import { Stage } from './Stage';

const Editor = lazy(() => import('./editor/Editor'));

const KEY = 'kuis:host';
/** The quiz in the address, /host?kuis=12. Without one, the page shows the list. Links load the page again, so it never changes. */
const quiz = new URLSearchParams(location.search).get('kuis');
/** The quiz whose questions are edited, /host?edit=12. */
const edit = location.pathname === '/host' ? new URLSearchParams(location.search).get('edit') : null;

export interface Room {
  type: 'host';
  code: string;
  token: string;
  joinUrl: string;
}

/**
 * The game of this window. The browser keeps it with the page in its history, so loading the page again goes on with it. The newest game
 * of the whole browser (KEY) is only offered: another window may be running it, and joining would take it over.
 */
const ofWindow = {
  get: () => ((history.state as Room | null)?.type === 'host' ? (history.state as Room) : null),
  set: (room: Room | null) => history.replaceState(room, ''),
};
// The teacher chose to go on with the newest game. From here on it is the game of this window.
if (location.pathname + location.search === resumeAddress) history.replaceState(saved.get<Room>(KEY), '', '/host');

const forget = (room: Room | null) => {
  if (saved.get<Room>(KEY)?.code === room?.code) saved.set(KEY, null); // another window may have opened a newer one
};

/** The editor comes first, so opening it never takes over a game that is running in another window. */
export default function HostApp() {
  if (edit === null) return <Host />;
  return (
    <Login plain>
      <Editor quiz={edit} />
    </Login>
  );
}

function Host() {
  const [room, setRoom] = useState(ofWindow.get);
  const { state, deadline, joinUrl, lost, stopped: last, send } = useGame(room);
  const stopped = last?.hello === room ? last : null; // not the end of the room before this one

  const gone = stopped !== null && stopped.reason !== 'replaced' && state?.phase !== 'finished';

  const replaced = stopped?.reason === 'replaced';

  useEffect(() => {
    if (gone) forget(room);
    if (gone || replaced) ofWindow.set(null); // loading the page again must not take it back
  }, [gone, replaced, room]);

  const enter = (next: Room) => {
    saved.set(KEY, next);
    ofWindow.set(next);
    setRoom(next);
  };
  const leave = () => {
    forget(room);
    ofWindow.set(null);
    location.assign('/host');
  };

  if (replaced) {
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 className="text-4xl font-bold text-balance">{id.errors.replaced}</h1>
        <HostButton primary onClick={() => enter({ ...room! })}>
          {id.reopen}
        </HostButton>
      </main>
    );
  }
  if (!room || gone) {
    const newest = saved.get<Room>(KEY);
    const running = newest !== null && newest.code !== room?.code; // not the one that just ended here
    return <Login>{quiz === null ? <QuizList running={running} /> : <Setup quiz={quiz} running={running} onOpen={enter} />}</Login>;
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
