import { Button } from 'konsta/react';
import { useCallback, useState } from 'react';
import { accentFill, Lost, LostBanner } from '../shared';
import { id } from '../strings';
import { type Hello, saved, useGame } from '../useGame';
import { JoinForm } from './JoinForm';
import { Play } from './Play';
import { Recap } from './Recap';

const KEY = 'kuis:player';
type Seat = { code: string; token: string };

function resume(): Hello | null {
  const seat = saved.get<Seat>(KEY);
  const asked = new URLSearchParams(location.search).get('kode');
  return seat && (!asked || asked === seat.code) ? { type: 'join', ...seat } : null;
}

export function PlayerApp() {
  const [hello, setHello] = useState<Hello | null>(resume);
  /** The ID number that was last sent, only until this player is in. `studentIdAgain` keeps it from the next one on this phone. */
  const [studentId, setStudentId] = useState<string>();
  const remember = useCallback((code: string, token: string) => {
    saved.set(KEY, { code, token });
    setStudentId(undefined);
  }, []);
  const { state, deadline, lost, stopped, send } = useGame(hello, remember);

  if (stopped?.reason === 'replaced' && hello) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
        <h1 className="text-2xl font-bold text-balance">{id.errors.replaced}</h1>
        <Button large rounded colors={accentFill} onClick={() => setHello(resume())}>
          {id.reopen}
        </Button>
      </main>
    );
  }

  // The recap stays readable after the server has cleaned the game up.
  if (state?.phase === 'finished') {
    return (
      <Recap
        state={state}
        onLeave={() => {
          saved.set(KEY, null);
          history.replaceState(null, '', '/');
          setHello(null);
        }}
      />
    );
  }

  if (!hello || stopped) {
    if (stopped && !['server_full', 'too_many_codes'].includes(stopped.reason)) saved.set(KEY, null);
    // An old session that no longer exists is not the player's mistake.
    const error = stopped?.reason === 'session_expired' ? null : (stopped?.reason ?? null);
    return (
      <JoinForm
        error={error}
        ask={stopped?.ask}
        last={hello}
        studentId={studentId}
        onJoin={(next) => {
          setStudentId(next.student_id);
          setHello(next);
        }}
      />
    );
  }

  if (!state) {
    return (
      <main className="flex min-h-dvh items-center justify-center text-mute">
        <LostBanner show={lost} />
        <p role="status">{id.loading}</p>
      </main>
    );
  }

  return (
    <Lost value={lost}>
      <LostBanner show={lost} />
      <Play key={state.phase_id} state={state} deadline={deadline} send={send} />
    </Lost>
  );
}
