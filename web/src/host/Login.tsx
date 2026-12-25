import { Fragment, type ReactNode, useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { call, offlineText, type Problem } from '../api';
import { Logo } from '../Logo';
import { PrivacyLink } from '../PrivacyLink';
import { id } from '../strings';
import { HostButton, listAddress } from './HostButton';

const t = id.login;

const describe = ({ kind, detail }: Problem) =>
  kind === 'wrong_address' && detail ? t.wrongAddress(detail) : (t.problems[kind] ?? offlineText);

interface Account {
  login: boolean;
  user?: { email: string; name: string; role: 'player' | 'host' | 'admin' };
  may_host?: boolean;
}

// Google puts its answer after "#". Read it once and take it out of the address bar and the history.
const fromGoogle = location.pathname === '/masuk' ? new URLSearchParams(location.hash.slice(1)) : null;
if (fromGoogle) history.replaceState(null, '', listAddress);

/** One attempt per page load, also when React mounts twice. */
let returned: Promise<unknown> | null = null;
function finishLogin() {
  if (!fromGoogle || fromGoogle.get('error') === 'access_denied') return Promise.resolve(); // cancelled at Google
  const id_token = fromGoogle.get('id_token');
  if (!id_token && !fromGoogle.has('error')) return Promise.resolve(); // the address was opened by hand
  if (!id_token) return Promise.reject({ kind: 'login_failed' } satisfies Problem);
  return call('/api/login', 'POST', { id_token, state: fromGoogle.get('state') ?? '' });
}

/** Shows its children to a teacher who may host, and otherwise the way to log in. plain: without the account at the top. */
export function Login({ plain, children }: { plain?: boolean; children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    returned ??= finishLogin();
    returned
      .catch((p: Problem) => setProblem(p))
      .then(() => call<Account>('/api/me'))
      .then(setAccount, setProblem);
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    // The browser's back button can show this page exactly as it was left, with its answers, also after logging out.
    // So it is left hidden, and shown again once the server says who is logged in now.
    const page = document.documentElement.style;
    const left = (e: PageTransitionEvent) => e.persisted && (page.visibility = 'hidden');
    const show = (now: Account | null, p: Problem | null) => {
      flushSync(() => {
        setAccount(now);
        setProblem(p);
      });
      page.visibility = '';
    };
    const back = (e: PageTransitionEvent) => {
      setBusy(false);
      if (e.persisted) call<Account>('/api/me').then((now) => show(now, null), (p) => show(null, p));
    };
    window.addEventListener('pagehide', left);
    window.addEventListener('pageshow', back);
    return () => {
      window.removeEventListener('pagehide', left);
      window.removeEventListener('pageshow', back);
    };
  }, []);

  const run = (work: Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work.catch((p: Problem) => {
      setBusy(false);
      setProblem(p);
    });
  };
  const start = () => !busy && run(call<{ url: string }>('/api/login/start', 'POST').then(({ url }) => location.assign(url)));
  const leave = () => !busy && run(call('/api/logout', 'POST').then(() => location.replace(listAddress)));

  const alert = problem && (
    <p role="alert" className="mt-6 max-w-[40ch] text-xl font-semibold text-bad">
      {describe(problem)}
    </p>
  );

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
      <Page title={t.notHost}>
        <p className="mt-4 max-w-[45ch] text-2xl text-pretty break-words">{t.notHostBody(account.user.email)}</p>
        {alert}
        <HostButton primary aria-disabled={busy} onClick={leave} className="mt-8 min-h-14 px-8 text-xl">
          {t.logout}
        </HostButton>
        <JoinLink />
      </Page>
    );
  }
  const own = <Fragment key={account.user.email}>{children}</Fragment>; // nothing stays for the next account
  if (plain) return own;
  return (
    <>
      <header className="flex flex-wrap items-center justify-end gap-x-2 px-6 py-3 sm:absolute sm:inset-x-0 sm:top-0">
        {problem && <p role="alert" className="font-semibold text-bad">{describe(problem)}</p>}
        <p className="min-w-0 truncate text-mute">{account.user.name}</p>
        <HostButton aria-disabled={busy} onClick={leave}>
          {t.logout}
        </HostButton>
      </header>
      {own}
    </>
  );
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col items-start justify-center px-8 py-12">
      <Logo className="w-72 text-xl" />
      <h1 className="mt-10 text-5xl font-bold text-balance">{title}</h1>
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
