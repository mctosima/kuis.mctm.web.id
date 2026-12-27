import { useEffect, useRef, useState } from 'react';
import { apiOrigin } from './api';
import { preload } from './rich/load.ts';
import type { GameState, StudentIdRequest } from './types';

export type Hello =
  | { type: 'host'; code: string; token: string }
  | { type: 'join'; code: string; name?: string; token?: string; student_id?: string };

export interface Stopped {
  reason: string;
  /** What was stopped. Just after a new hello, this is still the old one. */
  hello: Hello;
  /** When the quiz asks for an ID number. */
  ask?: StudentIdRequest;
}

// The server sends a beat every 10 seconds; longer silence means a dead link.
const SILENCE_MS = 25_000;
const FINAL = ['kicked', 'replaced', 'ended', 'cancelled'];

/** The teacher's window. Two of them can know the same game, so each asks before it connects, also after a lost connection. */
export interface Owner {
  /** Whether no other window has taken the game over since this one had it. */
  mine: () => boolean;
  /** The game changed, or the server has just accepted this window. */
  onState: (state: GameState) => void;
}

/** Keeps one browser attached to a game and reconnects until told to stop. */
export function useGame(hello: Hello | null, onJoined?: (code: string, token: string) => void, owner?: Owner) {
  const [state, setState] = useState<GameState | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [joinUrl, setJoinUrl] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [stopped, setStopped] = useState<Stopped | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const joined = useRef(onJoined);
  joined.current = onJoined;
  const owning = useRef(owner);
  owning.current = owner;

  useEffect(() => {
    if (!hello) return;
    let current = hello;
    let ws: WebSocket | undefined;
    let retry = 0;
    let retryTimer = 0;
    let heard = performance.now();
    let phaseId = -1;
    let over = false;

    setState(null);
    setJoinUrl(null);
    setStopped(null);
    setLost(false);

    const stop = (reason: string, ask?: StudentIdRequest) => {
      over = true;
      setStopped({ reason, hello, ask });
    };

    const connect = () => {
      window.clearTimeout(retryTimer);
      if (owning.current?.mine() === false) return stop('replaced');
      heard = performance.now();
      const mine = new WebSocket(`${apiOrigin.replace(/^http/, 'ws')}/ws`);
      ws = mine;
      socket.current = mine;
      mine.onopen = () => mine.send(JSON.stringify(current));
      mine.onmessage = (event) => {
        if (ws !== mine) return;
        heard = performance.now();
        const m = JSON.parse(event.data);
        if (m.join_url) setJoinUrl(m.join_url);
        const until = m.remaining_ms == null ? null : performance.now() + m.remaining_ms;
        if (m.type === 'state') {
          retry = 0;
          phaseId = m.phase_id;
          setLost(false);
          setDeadline(until);
          setState(m);
          preload(m.uses);
          owning.current?.onState(m);
        } else if (m.type === 'beat' && m.phase_id === phaseId) {
          setDeadline(until);
        } else if (m.type === 'joined') {
          // From here on, reconnect as the same player.
          current = { type: 'join', code: m.code, token: m.token };
          joined.current?.(m.code, m.token);
        } else if (m.type === 'error') {
          stop(m.error, m.error.startsWith('student_id_') ? m : undefined);
        }
      };
      mine.onclose = (event) => {
        if (over || ws !== mine) return;
        if (event.code === 4000 && FINAL.includes(event.reason)) return stop(event.reason);
        setLost(true);
        retryTimer = window.setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
      };
    };

    const check = () => {
      if (over || !ws || document.hidden) return;
      const silent = performance.now() - heard > SILENCE_MS;
      if (ws.readyState === WebSocket.CLOSED || silent) {
        const old = ws;
        setLost(true);
        connect();
        old.close();
      }
    };

    connect();
    const watchdog = window.setInterval(check, 5000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => {
      over = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      ws?.close();
    };
  }, [hello]);

  const send = (message: object) => {
    if (socket.current?.readyState === WebSocket.OPEN && state) {
      socket.current.send(JSON.stringify({ phase_id: state.phase_id, ...message }));
    }
  };

  return { state, deadline, joinUrl, lost, stopped, send };
}

/** Small JSON store that survives private mode and blocked storage. */
const store = (area: () => Storage) => ({
  get<T>(key: string): T | null {
    try {
      return JSON.parse(area().getItem(key) ?? 'null');
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      if (value === null) area().removeItem(key);
      else area().setItem(key, JSON.stringify(value));
    } catch {
      // Without storage the game still works; it just cannot resume.
    }
  },
});

/** Shared by all windows of this browser. */
export const saved = store(() => localStorage);
/** Only for this window. A duplicated window starts with a copy. */
export const savedHere = store(() => sessionStorage);
