import { lazy, useEffect, useState } from 'react';
import { cn, LostBanner } from '../shared';
import { id } from '../strings';
import { saved, useGame } from '../useGame';
import { ControlBar } from './ControlBar';
import { Finish } from './Finish';
import { HostButton } from './HostButton';
import { Lobby } from './Lobby';
import { Login } from './Login';
import { Paused } from './Paused';
import { QuizList } from './QuizList';
import { Setup } from './Setup';
import { Stage } from './Stage';

const Editor = lazy(() => import('./editor/Editor'));
const Settings = lazy(() => import('./settings/Settings'));

const KEY = 'kuis:host';
/** The quiz in the address, /host?kuis=12. Without one, the page shows the list. Links load the page again, so it never changes. */
const quiz = new URLSearchParams(location.search).get('kuis');
/** The list itself, /host?daftar. Any other address goes on with the game of this browser, so the projector can be loaded again. */
const onlyList = new URLSearchParams(location.search).has('daftar');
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
  const [room, setRoom] = useState(() => (onlyList ? null : saved.get<Room>(KEY)));
  const { state, deadline, joinUrl, lost, stopped: last, send } = useGame(room);
  const stopped = last?.hello === room ? last : null; // not the end of the room before this one

  const gone = stopped !== null && stopped.reason !== 'replaced' && state?.phase !== 'finished';

  useEffect(() => {
    // Another window may have opened a newer room.
    if (gone && saved.get<Room>(KEY)?.code === room?.code) saved.set(KEY, null);
  }, [gone, room]);

  const enter = (next: Room) => {
    saved.set(KEY, next);
    setRoom(next);
  };
  const leave = () => {
    saved.set(KEY, null);
    location.assign('/host');
  };

  if (stopped?.reason === 'replaced') {
    return (
      <main className="flex min-h-dvh flex-col items-start justify-center gap-6 px-[8vw]">
        <h1 className="text-4xl font-bold text-balance">{id.errors.replaced}</h1>
        <HostButton primary onClick={() => setRoom(saved.get<Room>(KEY))}>
          {id.reopen}
        </HostButton>
      </main>
    );
  }
  if (!room || gone) {
    return <Login>{quiz === null ? <QuizList running={onlyList && saved.get<Room>(KEY) !== null} /> : <Setup quiz={quiz} onOpen={enter} />}</Login>;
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
      <main className={cn('flex flex-1 flex-col', !scene && 'px-[4vw] pt-[3vh] pb-24')}>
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
