import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { call, offlineText, type Problem } from '../api';
import { Logo } from '../Logo';
import { PrivacyLink } from '../PrivacyLink';
import { cn } from '../shared';
import { id } from '../strings';
import { saved, savedHere } from '../useGame';
import { Access } from './Access';
import { adminAddress, HostButton, HostLink, listAddress } from './HostButton';
import { Hidden } from './hidden.ts';
import { Modal } from './Modal';

const t = id.login;

const describe = ({ kind, detail }: Problem) =>
  kind === 'wrong_address' && detail ? t.wrongAddress(detail) : (t.problems[kind] ?? offlineText);

const CHANGE = 'kuis:login';
/** Another value after every login and logout in this browser, also one whose answer was lost, because it may have worked. */
export const loginChange = () => saved.get<string>(CHANGE);
const changed = () => saved.set(CHANGE, `${Date.now()}-${Math.random()}`);
/** A login or logout. When the server refuses it, nothing has changed for the other windows. */
const change = (path: string, body?: object) =>
  call(path, 'POST', body).then(changed, (p: Problem) => {
    if (p.kind === 'offline') changed();
    throw p;
  });

interface Account {
  login: boolean;
  user?: { email: string; name: string; role: 'player' | 'host' | 'admin' };
  may_host?: boolean;
}

// Google puts its answer after "#". Read it once and take it out of the address bar and the history.
const fromGoogle = location.pathname === '/masuk' ? new URLSearchParams(location.hash.slice(1)) : null;
if (fromGoogle) history.replaceState(null, '', listAddress);
/** Whether this page was opened by coming back from Google. */
export const backFromGoogle = fromGoogle !== null;

/** Google always comes back to /masuk. The mail about a request opens the Admin page, so that is where its login has to end. */
const AFTER = 'kuis:after-login-page';

/** One attempt per page load, also when React mounts twice. */
let returned: Promise<unknown> | null = null;
function finishLogin() {
  if (!fromGoogle || fromGoogle.get('error') === 'access_denied') return Promise.resolve(); // cancelled at Google
  const id_token = fromGoogle.get('id_token');
  if (!id_token && !fromGoogle.has('error')) return Promise.resolve(); // the address was opened by hand
  if (!id_token) return Promise.reject({ kind: 'login_failed' } satisfies Problem);
  return change('/api/login', { id_token, state: fromGoogle.get('state') ?? '' }).then(() => {
    if (savedHere.get(AFTER) !== adminAddress) return;
    savedHere.set(AFTER, null);
    location.replace(adminAddress);
    return new Promise(() => {}); // until this page is gone
  });
}

/** Why the page is hidden, or null when it is not: after the browser's back button, and after a login or logout in another window. */
type Away = 'checking' | 'logged_out' | Problem | null;

/** Shows its children to a teacher who may host, and otherwise the way to log in. plain: without the account at the top. guest: for an account that may not host. */
export function Login({ plain, guest, children }: { plain?: boolean; guest?: ReactNode; children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [away, setAway] = useState<Away>(null);

  /** Whether the children are on the page. They stay there, hidden, until somebody else is known to be logged in, because they may hold unsaved text. */
  const open = account !== null && (!account.login || account.may_host === true);
  const turn = useRef(0);
  /** The login or logout that the last question to the server came after. Undefined until the first one, which waits for the answer from Google. */
  const known = useRef<string | null>(undefined);
  /** "Keluar" was pressed here, and its answer was lost. */
  const leaving = useRef(false);
  /** Asks who is logged in now. Only the answer to the last question counts. */
  const ask = (signal?: AbortSignal) => {
    const mine = ++turn.current;
    known.current = loginChange();
    call<Account>('/api/me', 'GET', undefined, { signal }).then(
      (now) => {
        if (mine !== turn.current) return;
        const same = now.login === account?.login && now.user?.email === account.user?.email;
        const left = leaving.current;
        leaving.current = false;
        if (open && !same && now.login && !now.user) return left ? location.replace(listAddress) : setAway('logged_out');
        // Access was taken away. The editor and the settings stay, because they may hold unsaved text, and say it themselves.
        const lost = open && !plain && now.may_host !== account?.may_host;
        if (!open || !same || lost) {
          setAccount(now);
          // Not on the first load, where it may be why the login failed, nor when it says that "Keluar" did not work.
          if (signal && !(left && same)) setProblem(null);
        }
        setAway(null);
      },
      (p: Problem) => {
        if (mine !== turn.current) return;
        if (!account) setProblem(p); // there is nothing to hide yet
        setAway(account && p);
      },
    );
  };
  const check = () => {
    setAway('checking');
    ask(AbortSignal.timeout(8_000));
  };
  useEffect(() => {
    returned ??= finishLogin();
    returned.catch((p: Problem) => setProblem(p)).then(() => ask());
  }, []);
  const focused = useRef<Element | null>(null);
  const hide = () => {
    if (!away) focused.current = document.activeElement;
    flushSync(() => setAway('checking'));
  };
  useEffect(() => {
    // Somebody logged in or out in another window. This one may still show questions and answers of the teacher before.
    const elsewhere = () => {
      if (known.current === undefined || loginChange() === known.current) return false;
      hide();
      check();
      return true;
    };
    // The browser's back button can show this page exactly as it was left, with its answers, also after logging out.
    // So it is left hidden, and shown again once the server says who is logged in now.
    const left = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      turn.current++; // an answer that is still on its way is too old
      hide();
    };
    const back = (e: PageTransitionEvent) => {
      setBusy(false);
      if (e.persisted) check();
      else elsewhere();
    };
    const online = () => away && away !== 'checking' && away !== 'logged_out' && check();
    const seen = () => {
      if (document.hidden || elsewhere()) return; // a sleeping window can have missed the event
      if (away && away !== 'checking') check(); // perhaps back from logging in
    };
    window.addEventListener('pagehide', left);
    window.addEventListener('pageshow', back);
    window.addEventListener('storage', elsewhere);
    window.addEventListener('online', online);
    document.addEventListener('visibilitychange', seen);
    return () => {
      window.removeEventListener('pagehide', left);
      window.removeEventListener('pageshow', back);
      window.removeEventListener('storage', elsewhere);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', seen);
    };
  });
  useLayoutEffect(() => {
    const before = focused.current;
    if (away || !(before instanceof HTMLElement)) return;
    // The window for questions from an AI is made again, so its fields are new.
    (before.isConnected ? before : document.getElementById(before.id))?.focus({ preventScroll: true });
    focused.current = null;
  }, [away]);

  const run = (work: Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work.catch((p: Problem) => {
      setBusy(false);
      setProblem(p);
    });
  };
  const start = () => {
    if (busy) return;
    if (location.pathname === adminAddress) savedHere.set(AFTER, adminAddress);
    else if (!fromGoogle) savedHere.set(AFTER, null); // otherwise the login was cancelled or refused, and this is the next try
    run(call<{ url: string }>('/api/login/start', 'POST').then(({ url }) => location.assign(url)));
  };
  /** Without an answer it may have worked, so this window hides like the others, which the browser tells about it. */
  const unsure = (p: Problem) => {
    if (p.kind === 'offline') {
      leaving.current = true;
      hide();
      check();
    }
    throw p; // when the page comes back, it says why the teacher is still logged in
  };
  const leave = () => !busy && run(change('/api/logout').then(() => location.replace(listAddress), unsure));

  const alert = problem && (
    <p role="alert" className="mt-6 max-w-[40ch] text-xl font-semibold text-bad">
      {describe(problem)}
    </p>
  );

  const page = () => {
    if (!account) {
      return problem ? (
        <Page title={t.title}>
          {alert}
          <HostButton primary onClick={() => location.reload()} className="mt-8 min-h-14 px-8 text-xl">
            {id.host.retry}
          </HostButton>
        </Page>
      ) : null;
    }
    if (!account.login) return children;
    if (!account.user) {
      return (
        <Page title={t.title}>
          <p className="mt-4 max-w-[45ch] text-2xl text-pretty">{t.intro}</p>
          {alert}
          <HostButton primary aria-disabled={busy} onClick={start} className="mt-8 min-h-14 px-8 text-xl">
            {busy ? t.opening : t.withGoogle}
          </HostButton>
          <JoinLink />
          <PrivacyLink className="text-xl" />
        </Page>
      );
    }
    if (!account.may_host) {
      return (
        <Access key={account.user.email} email={account.user.email} page={(title, body) => <Page title={title}>{body}</Page>}>
          {guest}
          {alert}
          <div className="mt-6 -ml-5 flex flex-wrap items-center gap-x-2">
            <HostButton aria-disabled={busy} onClick={leave} className="text-xl text-accent">
              {t.logout}
            </HostButton>
            <HostLink href="/" className="text-xl text-accent">
              {id.host.joinInstead}
            </HostLink>
          </div>
        </Access>
      );
    }
    const own = <Fragment key={account.user.email}>{children}</Fragment>; // nothing stays for the next account
    if (plain) return own;
    return (
      <>
        <header className="flex flex-wrap items-center justify-end gap-x-2 px-6 py-3 sm:absolute sm:inset-x-0 sm:top-0">
          {problem && <p role="alert" className="font-semibold text-bad">{describe(problem)}</p>}
          <p className="min-w-0 truncate text-mute">{account.user.name}</p>
          {account.user.role === 'admin' && location.pathname !== adminAddress && <HostLink href={adminAddress}>{id.admin.title}</HostLink>}
          <HostButton aria-disabled={busy} onClick={leave}>
            {t.logout}
          </HostButton>
        </header>
        {own}
      </>
    );
  };
  return (
    <>
      {/* The browser makes an open dialog visible again by itself. */}
      <div inert={away !== null} className={cn(away !== null && 'invisible [&_dialog]:invisible')}>
        <Hidden value={away !== null}>{page()}</Hidden>
      </div>
      {away && <AwayScreen away={away} onCheck={check} />}
    </>
  );
}

/** Stands in front of the hidden page. A modal, because a dialog of the page itself may still be open. */
function AwayScreen({ away, onCheck }: { away: NonNullable<Away>; onCheck: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const out = away === 'logged_out';
  useEffect(() => box.current?.focus(), [away]);
  return (
    <Modal full label={out ? t.awayTitle : id.appName} onClose={() => {}}>
      <main className="mx-auto flex min-h-dvh max-w-5xl flex-col items-start justify-center px-8 py-12">
        <Logo className="w-72 max-w-full text-lg sm:text-xl" />
        <div ref={box} tabIndex={-1} className="mt-10 outline-none!">
          {away === 'checking' ? (
            <p role="status" className="text-xl">
              {id.loading}
            </p>
          ) : (
            <>
              <h1 role="alert" className={cn('font-bold text-balance', out ? 'text-4xl' : 'max-w-[40ch] text-2xl')}>
                {out ? t.awayTitle : describe(away)}
              </h1>
              <p className="mt-4 max-w-[45ch] text-xl text-pretty">{out ? t.awayBody : t.awaySafe}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                {out && (
                  <HostLink primary href={listAddress} target="_blank" className="min-h-14 px-8 text-xl">
                    {id.editor.login}
                  </HostLink>
                )}
                <HostButton primary={!out} onClick={onCheck} className="min-h-14 px-8 text-xl">
                  {out ? t.awayDone : id.host.retry}
                </HostButton>
              </div>
            </>
          )}
        </div>
      </main>
    </Modal>
  );
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col items-start justify-center px-8 py-12">
      <Logo className="w-72 max-w-full text-lg sm:text-xl" />
      <h1 id="page-title" tabIndex={-1} className="mt-10 text-4xl font-bold text-balance outline-none! sm:text-5xl">{title}</h1>
      {children}
    </main>
  );
}

function JoinLink() {
  return (
    <a href="/" className="mt-6 inline-flex min-h-11 items-center text-xl font-semibold text-accent hover:underline">
      {id.host.joinInstead}
    </a>
  );
}
