// The Admin page, /admin: who asked to host, who is a host, and whether others can ask. The server checks every request again.
import { ChevronLeft } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { call, offlineText, type Problem } from '../api';
import { id } from '../strings';
import type { Applicant, Applicants } from '../types';
import { HostButton, listAddress } from './HostButton';
import { Modal } from './Modal';
import { Switch } from './Switch';
import { useShownAgain } from './useShownAgain';

const t = id.admin;
type Decision = 'approve' | 'refuse' | 'revoke';

/** Everything is inside Login, which hides or removes it, so nothing here may be put outside this tree. */
export default function Admin() {
  const [list, setList] = useState<Applicants | null>(null);
  const [failed, setFailed] = useState<Problem | null>(null);
  /** The account, or the switch, that is being changed. One at a time. */
  const [busy, setBusy] = useState<number | 'open' | null>(null);
  /** What went wrong with it. */
  const [problem, setProblem] = useState<{ at: number | 'open'; kind: Problem['kind'] } | null>(null);
  const [done, setDone] = useState('');
  const [revoking, setRevoking] = useState<Applicant | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  /** Only the last answer about the list counts, also when it is the answer to a change. */
  const turn = useRef(0);

  /** Whether the list is up to date now. */
  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const now = await call<Applicants>('/api/admin/hosts');
      if (mine !== turn.current) return true; // something newer is shown
      setList(now);
      setFailed(null);
      return true;
    } catch (p) {
      if (mine === turn.current) setFailed(p as Problem);
      return false;
    }
  }, []);
  useEffect(() => void load(), [load]);
  useShownAgain(load);

  /** work sends one change, and returns the list with it and what to say. */
  const change = async (at: number | 'open', work: () => Promise<{ next: (list: Applicants) => Applicants; message: string }>) => {
    if (busy !== null) return;
    setBusy(at);
    setProblem(null);
    setDone('');
    try {
      const { next, message } = await work();
      turn.current++;
      flushSync(() => {
        setList((list) => list && next(list));
        setRevoking(null);
        setDone(message);
        setBusy(null);
      });
      if (at !== 'open') status.current?.focus({ preventScroll: true }); // its buttons moved to another list
      void load(); // somebody else may have asked in the meantime
    } catch (p) {
      const { kind } = p as Problem;
      if (kind === 'login_required') return location.reload();
      const outdated = kind === 'request_changed' || kind === 'account_not_found'; // another window decided
      const fresh = !outdated || (await load());
      flushSync(() => {
        if (outdated) setRevoking(null);
        if (fresh) setProblem({ at, kind }); // without the new list, the page says that instead
        setBusy(null);
      });
      if (outdated) document.getElementById('trouble')?.focus();
    }
  };
  const decide = (a: Applicant, decision: Decision) =>
    void change(a.id, async () => {
      const now = await call<Applicant>(`/api/admin/hosts/${a.id}`, 'POST', { decision, version: a.version });
      return {
        next: (list) => ({ ...list, accounts: [now, ...list.accounts.filter((other) => other.id !== a.id)] }), // the latest first
        message: t.done[decision](a.name, list!.mail),
      };
    });
  const toggle = (open: boolean) =>
    void change('open', async () => {
      await call('/api/admin/hosts', 'PATCH', { open });
      return { next: (list) => ({ ...list, open }), message: open ? t.opened : t.closed };
    });
  /** The window that asks before taking access away. It never opens with an old error. */
  const ask = (a: Applicant | null) => {
    if (busy !== null) return;
    setProblem(null);
    setRevoking(a);
  };
  const say = (kind: Problem['kind']) => t.problems[kind] ?? offlineText;
  const trouble = (at: number | 'open') =>
    problem?.at === at && (
      <p id="trouble" role="alert" tabIndex={-1} className="mt-2 text-lg font-semibold text-pretty text-bad">
        {say(problem.kind)}
      </p>
    );

  const people = (title: string, none: string | null, all: Applicant[], actions: (a: Applicant) => ReactNode) =>
    (all.length > 0 || none) && (
      <section className="mt-10">
        <h2 className="text-2xl font-bold">
          {title} {all.length > 0 && <span className="font-normal text-mute tabular-nums">{all.length}</span>}
        </h2>
        {all.length === 0 ? (
          <p className="mt-3 max-w-[55ch] text-lg text-pretty">{none}</p>
        ) : (
          <ul className="mt-3 divide-y divide-line overflow-hidden rounded-3xl bg-tile">
            {all.map((a) => (
              <li key={a.id} aria-busy={busy === a.id} className="px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1 basis-72 text-lg wrap-anywhere">
                    <h3 className="text-xl font-semibold">{a.name}</h3>
                    {a.institution && <p>{a.institution}</p>}
                    <p className="text-mute">{a.google_name === a.name ? a.email : t.account(a.google_name, a.email)}</p>
                    {(a.decided_at ?? a.asked_at) && <p className="text-mute tabular-nums">{t.when(a)}</p>}
                  </div>
                  <div className="-mx-5 flex flex-wrap sm:mx-0">{actions(a)}</div>
                </div>
                {!revoking && trouble(a.id)}
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  const action = (a: Applicant, label: string, onClick: () => void, className: string) => (
    <HostButton aria-label={`${label} ${a.name}`} aria-disabled={busy !== null} onClick={onClick} className={className}>
      {label}
    </HostButton>
  );
  const approve = (a: Applicant) => action(a, t.approve, () => decide(a, 'approve'), 'text-accent');
  const of = (...states: Applicant['status'][]) => list!.accounts.filter((a) => states.includes(a.status));

  return (
    <main className="mx-auto max-w-4xl px-4 pt-4 pb-[max(4rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-20">
      <a href={listAddress} className="inline-flex min-h-11 items-center gap-1 text-lg font-semibold text-accent hover:underline">
        <ChevronLeft aria-hidden className="-ml-1 size-6" />
        {id.quizzes.title}
      </a>
      <h1 className="mt-2 text-4xl font-bold text-balance">{t.title}</h1>
      {failed && (
        <div className="mt-6">
          <p role="alert" className="max-w-[50ch] text-xl font-semibold text-pretty">
            {say(failed.kind)}
          </p>
          {failed.kind !== 'not_admin' && (
            <HostButton primary onClick={() => (failed.kind === 'login_required' ? location.reload() : void load())} className="mt-5 px-6">
              {failed.kind === 'login_required' ? id.login.again : id.host.retry}
            </HostButton>
          )}
        </div>
      )}
      {!list && !failed && (
        <p role="status" className="mt-6 text-lg text-mute">
          {id.loading}
        </p>
      )}
      {list && !['not_admin', 'not_host', 'login_required'].includes(failed?.kind ?? '') && (
        <>
          <p ref={status} role="status" tabIndex={-1} className="mt-3 min-h-7 text-lg text-pretty wrap-anywhere outline-none!">
            {done}
          </p>
          {problem && problem.at !== 'open' && !list.accounts.some((a) => a.id === problem.at) && trouble(problem.at)}
          {people(t.waiting, list.open ? t.noneWaiting : t.noneWhileClosed, of('waiting'), (a) => (
            <>
              {approve(a)}
              {action(a, t.refuse, () => decide(a, 'refuse'), 'text-bad')}
            </>
          ))}
          <section className="mt-10 rounded-3xl bg-tile px-5 py-4 sm:px-6">
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
              <span className="text-xl font-semibold text-pretty">{t.accept}</span>
              <Switch checked={list.open} aria-disabled={busy !== null} aria-describedby="accept-help" onChange={(e) => toggle(e.target.checked)} />
            </label>
            <p id="accept-help" className="mt-1 max-w-[60ch] text-lg text-pretty text-mute">
              {t.acceptHelp} {!list.mail && t.noMail}
            </p>
            {trouble('open')}
          </section>
          {people(t.hosts, t.noHosts, of('approved'), (a) => action(a, t.revoke, () => ask(a), 'text-bad'))}
          {people(t.others, null, of('refused', 'revoked'), approve)}
          {revoking && (
            <Modal label={t.revokeTitle(revoking.name)} alert onClose={() => ask(null)}>
              <h2 className="text-2xl font-bold text-balance wrap-anywhere">{t.revokeTitle(revoking.name)}</h2>
              <p className="mt-2 text-lg text-pretty">{t.revokeBody}</p>
              {trouble(revoking.id)}
              <div className="mt-6 flex justify-end gap-2">
                <HostButton aria-disabled={busy !== null} onClick={() => ask(null)}>
                  {id.host.cancel}
                </HostButton>
                <HostButton danger aria-disabled={busy !== null} onClick={() => decide(revoking, 'revoke')}>
                  {busy === revoking.id ? t.revoking : t.revoke}
                </HostButton>
              </div>
            </Modal>
          )}
        </>
      )}
    </main>
  );
}
