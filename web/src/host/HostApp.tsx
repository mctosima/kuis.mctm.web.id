import { lazy, useCallback, useEffect, useRef, useState } from 'react';
import { call, type Problem } from '../api';
import { cn, LostBanner } from '../shared';
import { id } from '../strings';
import { saved, savedHere, useGame } from '../useGame';
import { ControlBar } from './ControlBar';
import { Finish } from './Finish';
import { adminAddress, HostButton, HostLink, listAddress, resumeAddress } from './HostButton';
import { Lobby } from './Lobby';
import { backFromGoogle, Login, loginChange } from './Login';
import { Paused } from './Paused';
import { QuizList } from './QuizList';
import { chooseRoom, findRoom, keepRoom, readRooms, type Room, without } from './rooms';
import { Setup } from './Setup';
import { Stage } from './Stage';
import { useShownAgain } from './useShownAgain';

const Editor = lazy(() => import('./editor/Editor'));
const Settings = lazy(() => import('./settings/Settings'));
const Admin = lazy(() => import('./Admin'));
const Reports = lazy(() => import('./report/Reports'));

const KEY = 'kuis:host';
/** The server's answers when this window may not have its game: nobody is logged in, or somebody else. */
const REFUSED = ['login_required', 'not_host', 'not_yours'];
/** The quiz in the address, /host?kuis=12. Without one, the page shows the list. Links load the page again, so it never changes. */
const quiz = new URLSearchParams(location.search).get('kuis');
/** The quiz whose questions are edited, /host?edit=12. */
const edit = location.pathname === '/host' ? new URLSearchParams(location.search).get('edit') : null;
/** The quiz whose settings are changed, /host?atur=12. */
const adjust = location.pathname === '/host' ? new URLSearchParams(location.search).get('atur') : null;

/** The finished game in the address, /host?laporan=12, or an empty text for the list, /host?laporan. */
const report = location.pathname === '/host' ? new URLSearchParams(location.search).get('laporan') : null;

/** The room is kept with the page in the window's history, so a reload and the back button find it again. */
const ofWindow = {
  get: () => ((history.state as Room | null)?.type === 'host' ? (history.state as Room) : null),
  set: (room: Room | null, address?: string) => history.replaceState(room, '', address),
};

/**
 * Who has a game. The server gives each window that it accepts a higher claim. A window keeps its own, and the browser keeps the highest one that any
 * window has seen. So the server decides the order, also when a frozen window reads its messages late. A window goes straight into its game only
 * while no other has a higher claim: after a reload, a lost connection, or the back button. Otherwise only the teacher can move the game, with take().
 */
const claimKey = (room: Room) => `${KEY}:${room.code}`;
const claimIn = (store: typeof saved, room: Room) => {
  const claim = store.get(claimKey(room));
  return typeof claim === 'number' ? claim : 0; // none yet, or the random text of an older version
};
const mine = (room: Room) => claimIn(savedHere, room) >= claimIn(saved, room);
const claim = (room: Room, given = 0) => {
  // Never lower than before: a server whose clock was set back must not lock the teacher out.
  if (given > claimIn(savedHere, room)) savedHere.set(claimKey(room), given);
  const own = claimIn(savedHere, room); // unchanged when the window cannot keep it, so it never locks itself out
  if (own > claimIn(saved, room)) saved.set(claimKey(room), own);
};

/** The teacher chose this window for the game: it opens a new one, or adopts the claim of the window that has it. */
const take = (room: Room | null, address?: string) => {
  if (room) savedHere.set(claimKey(room), saved.get(claimKey(room)));
  ofWindow.set(room, address);
};

/** KEY holds the games of this browser, the one that a teacher chose last first. The start pages of all windows offer the first that can go on. */
const rooms = () => readRooms(saved.get(KEY));
const stopOffering = (room: Room) => saved.set(KEY, without(rooms(), room));
const forget = (room: Room) => {
  stopOffering(room);
  saved.set(claimKey(room), null);
  savedHere.set(claimKey(room), null);
  ofWindow.set(null);
  regained(room);
};

/**
 * The game whose final screen this window lost because nobody was logged in any more. The start page does not offer a finished game.
 * Kept until the server lets this window have a game, that one or a newer one, because another teacher may log in first.
 */
const AFTER_LOGIN = `${KEY}:after-login`;
const isLost = (room: Room) => readRooms(savedHere.get(AFTER_LOGIN))[0]?.code === room.code;
const regained = (room: Room) => isLost(room) && savedHere.set(AFTER_LOGIN, null);
/**
 * The last login or logout in this browser when the server refused that game to this page. After the next one, the page tries again by itself.
 * NOBODY: it was refused because nobody was logged in, so it tries again as soon as somebody is, also when they already were by the time it heard of it.
 */
const NOBODY = '';
let refusedAfter: string | null | undefined;
const takeAfterLogin = () => {
  // Without either, the teacher chose to open the list. Once for each login, or a refused page would load again forever.
  if (refusedAfter === undefined ? !backFromGoogle : loginChange() === refusedAfter) return null;
  const [room] = readRooms(savedHere.get(AFTER_LOGIN));
  if (!room) return null;
  if (!mine(room)) {
    regained(room); // another window has it now
    return null;
  }
  ofWindow.set(room); // so a reload finds it again
  return room;
};

/** Resolves once the server answers, whatever it says. */
async function reachable(signal: AbortSignal) {
  while (!signal.aborted) {
    const offline = await call('/api/me', 'GET', undefined, { signal: AbortSignal.timeout(4_000) }).then(() => false, (p: Problem) => p.kind === 'offline');
    if (!offline) return;
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

// The teacher chose to go on with the game that was offered, which is the first one.
if (location.pathname + location.search === resumeAddress) take(rooms()[0] ?? null, '/host');

/** These come first, so opening them never takes over a game that is running in another window. */
export default function HostApp() {
  if (location.pathname === adminAddress) return <Login guest={<Resume />}><Admin /></Login>;
  if (report !== null) return <Login guest={<Resume />}>{report === '' ? <Reports /> : <Reports game={report} />}</Login>;
  if (edit === null && adjust === null) return <Host />;
  return (
    <Login plain guest={<Resume />}>
      {edit !== null ? <Editor quiz={edit} /> : <Settings quiz={adjust!} />}
    </Login>
  );
}

function Host() {
  const [room, setRoom] = useState<Room | null>(ofWindow.get);
  /** The room that the teacher chose in this window, until the server accepts it. */
  const chosen = useRef<Room | null>(null);
  const { state, deadline, joinUrl, lost, stopped: last, send } = useGame(room, undefined, {
    mine: () => mine(room!),
    onState: ({ phase, host }) => {
      claim(room!, host?.claim);
      savedHere.set(AFTER_LOGIN, null);
      if (phase === 'finished') stopOffering(room!); // the claim stays, so this window can load its final screen again
      else saved.set(KEY, (chosen.current === room ? chooseRoom : keepRoom)(rooms(), room!));
      chosen.current = null;
    },
  });
  const stopped = last?.hello === room ? last : null; // not the end of the room before this one

  // Also on the final screen. The game is kept, because its teacher may log in again.
  const refused = stopped !== null && REFUSED.includes(stopped.reason);
  const gone = stopped !== null && !refused && stopped.reason !== 'replaced' && state?.phase !== 'finished';

  useEffect(() => {
    if (gone) forget(room!);
  }, [gone, room]);

  const nextImage = state?.host?.next_image;
  useEffect(() => {
    if (nextImage) new Image().src = nextImage; // so it is there at once when its question opens
  }, [nextImage]);

  const why = stopped?.reason;
  const lostFinal = refused && why === 'login_required' && state?.phase === 'finished';
  useEffect(() => {
    if (lostFinal) savedHere.set(AFTER_LOGIN, room);
    if (refused && isLost(room!)) refusedAfter = why === 'login_required' ? NOBODY : loginChange();
  }, [lostFinal, refused, why, room]);

  const shown = room !== null && !gone && !refused;
  useEffect(() => {
    if (!shown) return;
    // After a login or logout in another window, the server decides again whether this one may show the game. The connection cannot tell:
    // it is gone once a final screen is old, and it outlives a login that expired.
    const before = loginChange();
    const unmounted = new AbortController();
    let waiting = false;
    const check = async () => {
      if (waiting || loginChange() === before) return;
      waiting = true;
      // Without the server, loading again would only show the browser's error page. If asking itself fails, load again anyway.
      await reachable(unmounted.signal).catch(() => {});
      if (!unmounted.signal.aborted) location.reload();
    };
    window.addEventListener('storage', check);
    window.addEventListener('pageshow', check);
    return () => {
      unmounted.abort();
      window.removeEventListener('storage', check);
      window.removeEventListener('pageshow', check);
    };
  }, [shown, room]);

  /** Opens a new game, or takes this one back. */
  const enter = (next: Room) => {
    take(next);
    chosen.current = { ...next }; // a new object, so useGame connects again
    setRoom(chosen.current);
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
  if (!room || gone || refused) {
    return (
      <Login guest={<Resume />}>
        <Start onOpen={enter} onReturn={setRoom} />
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

function Start({ onOpen, onReturn }: { onOpen: (room: Room) => void; onReturn: (room: Room) => void }) {
  useEffect(() => {
    // Somebody is logged in now. The server decides whether it is the teacher of this game.
    const room = takeAfterLogin();
    if (!room) return;
    // This page can still have the old final screen in its memory. It must not come up, not even for a moment, before the server has accepted who is logged in.
    if (refusedAfter !== undefined) location.reload();
    else onReturn(room);
  }, [onReturn]);
  const running = useRunning();
  return quiz === null ? <QuizList running={running === true} /> : <Setup quiz={quiz} running={running} onOpen={onOpen} />;
}

/** For a teacher who lost access: a game that is running can still be finished. */
function Resume() {
  return (
    useRunning() && (
      <HostLink primary href={resumeAddress} className="mt-8 min-h-14 px-8 text-center text-xl whitespace-normal!">
        {id.quizzes.running}
      </HostLink>
    )
  );
}

/** Whether this browser has a game that can go on; null until the server has answered. */
function useRunning() {
  const [running, setRunning] = useState<boolean | null>(null);
  const check = useCallback(async () => {
    const ask = async ({ code, token }: Room) => {
      const signal = AbortSignal.timeout(4_000);
      const answer = await call<{ running: boolean; other?: boolean }>('/api/games/check', 'POST', { code, token }, { signal }).catch(() => null);
      if (!answer) return null; // it may still be running
      return answer.running ? 'running' : answer.other ? 'other' : 'over'; // other: of the teacher before, who may come back for it
    };
    const found = await findRoom(rooms, ask, stopOffering);
    if (found && rooms()[0]?.code !== found.code) saved.set(KEY, chooseRoom(rooms(), found)); // "Lanjutkan" opens the first
    setRunning(found !== null);
  }, []);
  useEffect(() => void check(), [check]);
  useShownAgain(check);
  return running;
}
