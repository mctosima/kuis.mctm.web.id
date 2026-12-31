// What an account sees that may not open quizzes: the form to ask for it, or where its request stands.
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { call, offlineText, type Problem } from '../api';
import { PrivacyLink } from '../PrivacyLink';
import { id } from '../strings';
import type { HostRequest } from '../types';
import { HostButton } from './HostButton';
import { useShownAgain } from './useShownAgain';

const t = id.access;
const field = 'mt-2 min-h-12 w-full rounded-xl border-2 border-mute/70 bg-surface px-4 text-xl aria-invalid:border-bad';

/** page puts a title above the text, as on the other login pages. children come last: logging out, and other ways to go on. */
export function Access({ email, page, children }: { email: string; page: (title: string, body: ReactNode) => ReactNode; children: ReactNode }) {
  const [now, setNow] = useState<HostRequest | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Only the last answer counts, also when it is the answer to a request that was sent. */
  const turn = useRef(0);
  const show = useCallback((next: HostRequest) => {
    turn.current++;
    setNow(next);
    setProblem(null);
  }, []);
  /** refused: why a request was just refused, which may put another text in the place of the form. */
  const load = useCallback(async (refused?: Problem) => {
    const mine = ++turn.current;
    try {
      const next = await call<HostRequest>('/api/host-request');
      if (mine !== turn.current) return;
      const put = () => {
        show(next);
        if (refused?.kind === 'requests_closed') setProblem(refused); // the page says the other reasons by itself
      };
      if (refused) flushSync(put); // the form then looks whether it is still there
      else put();
    } catch (p) {
      if (mine === turn.current) setProblem(p as Problem);
    }
  }, [show]);
  /** The form is gone, so the keyboard and the screen reader go to what took its place. */
  const asked = (next: HostRequest) => {
    flushSync(() => show(next));
    document.getElementById('page-title')?.focus();
  };
  const again = useCallback(() => void load(), [load]);
  useEffect(again, [again]);
  useShownAgain(again);

  if (!now) {
    if (!problem) return null;
    return page(
      id.login.notHost,
      <>
        <p role="alert" className="mt-4 max-w-[45ch] text-xl font-semibold text-pretty text-bad">
          {t.problems[problem.kind] ?? offlineText}
        </p>
        <HostButton primary onClick={() => (problem.kind === 'login_required' ? location.reload() : again())} className="mt-8 min-h-14 px-8 text-xl">
          {id.host.retry}
        </HostButton>
        {children}
      </>,
    );
  }

  const { open, request, again_at } = now;
  const said = (text: string) => <p className="mt-4 max-w-[45ch] text-2xl text-pretty wrap-anywhere">{text}</p>;
  const alert = problem && (
    <p role="alert" className="mt-4 max-w-[45ch] text-xl font-semibold text-pretty text-bad">
      {t.problems[problem.kind] ?? offlineText}
    </p>
  );
  if (request.status === 'waiting') {
    return page(
      t.waiting,
      <>
        {said(t.waitingBody(request, email, now.mail))}
        {alert}
        <HostButton primary onClick={() => location.reload()} className="mt-8 min-h-14 px-8 text-xl">
          {t.checkAgain}
        </HostButton>
        {children}
      </>,
    );
  }
  const ended = request.status === 'refused' ? t.refused : request.status === 'revoked' ? t.revoked : null;
  if (!open || again_at !== null) {
    return page(
      ended?.title ?? id.login.notHost,
      <>
        {said(ended ? [ended.body, open && again_at && t.askAgainFrom(again_at)].filter(Boolean).join(' ') : id.login.notHostBody(email))}
        {alert}
        {children}
      </>,
    );
  }
  return page(
    t.title,
    <>
      {said(ended ? `${ended.body} ${t.askAgainNow}` : t.intro(email))}
      <Form max={now.answer_max} mail={now.mail} onAsked={asked} onChanged={load} />
      {children}
    </>,
  );
}

function Form({ max, mail, onAsked, onChanged }: { max: number; mail: boolean; onAsked: (now: HostRequest) => void; onChanged: (refused: Problem) => Promise<void> }) {
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const refuse = (p: Problem) => {
    setProblem(p);
    const wrong = p.kind === 'name_invalid' ? 'name' : p.kind === 'institution_invalid' ? 'organization' : null;
    if (wrong) form.current?.querySelector<HTMLInputElement>(`[name=${wrong}]`)?.focus();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!name.trim()) return refuse({ kind: 'name_invalid' });
    if (!institution.trim()) return refuse({ kind: 'institution_invalid' });
    setBusy(true);
    setProblem(null);
    try {
      onAsked(await call<HostRequest>('/api/host-request', 'POST', { name, institution }));
      window.scrollTo(0, 0);
    } catch (p) {
      const { kind } = p as Problem;
      if (kind === 'already_host' || kind === 'login_required') return location.reload(); // approved, or logged out, in the meantime
      if (kind === 'requests_closed' || kind === 'request_waiting' || kind === 'request_too_soon') {
        await onChanged(p as Problem);
        if (!form.current) return document.getElementById('page-title')?.focus();
      }
      setBusy(false);
      refuse(p as Problem);
    }
  };
  const row = (key: 'name' | 'organization', label: string, value: string, change: (value: string) => void, wrong: Problem['kind']) => {
    const bad = problem?.kind === wrong;
    return (
      <div className="mt-5">
        <label htmlFor={`ask-${key}`} className="text-lg font-semibold">
          {label}
        </label>
        <input
          id={`ask-${key}`}
          name={key}
          autoComplete={key}
          value={value}
          onChange={(e) => change(e.target.value)}
          maxLength={max}
          aria-required
          aria-invalid={bad}
          aria-describedby={bad ? `ask-${key}-error` : undefined}
          className={field}
        />
        {bad && (
          <p id={`ask-${key}-error`} role="alert" className="mt-2 text-lg font-semibold text-pretty text-bad">
            {t.problems[wrong]}
          </p>
        )}
      </div>
    );
  };
  const elsewhere = problem && problem.kind !== 'name_invalid' && problem.kind !== 'institution_invalid';
  return (
    <form ref={form} onSubmit={submit} noValidate className="mt-3 w-full max-w-xl">
      {row('name', t.name, name, setName, 'name_invalid')}
      {row('organization', t.institution, institution, setInstitution, 'institution_invalid')}
      <p className="mt-5 text-lg text-pretty text-mute">{t.sent(mail)}</p>
      <div>
        <PrivacyLink className="text-lg" />
      </div>
      {elsewhere && (
        <p role="alert" className="mt-3 text-lg font-semibold text-pretty text-bad">
          {t.problems[problem.kind] ?? offlineText}
        </p>
      )}
      <HostButton primary type="submit" aria-disabled={busy} className="mt-5 min-h-14 px-8 text-xl">
        {busy ? t.asking : t.ask}
      </HostButton>
    </form>
  );
}
