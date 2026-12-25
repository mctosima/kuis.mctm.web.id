import { CircleAlert, CircleCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { offlineText, type Problem } from '../../api';
import { cn } from '../../shared';
import { id } from '../../strings';
import { HostButton, HostLink, listAddress } from '../HostButton';

const t = id.editor;
const button = 'px-3! text-accent';

export function Message({ stop, title, body, extra, children }: { stop?: boolean; title: string; body?: string; extra?: string | null; children?: ReactNode }) {
  const Icon = stop ? CircleAlert : CircleCheck;
  return (
    <div className="flex items-start gap-3">
      <Icon aria-hidden className={cn('mt-0.5 size-6 shrink-0', stop && 'text-bad')} />
      <div className="min-w-0 flex-1 lg:flex lg:items-center lg:justify-between lg:gap-6">
        <div className="max-w-[75ch]">
          <div role={stop ? 'alert' : 'status'}>
            <p className="text-lg font-semibold break-words text-pretty">{title}</p>
            {body && <p className="text-pretty">{body}</p>}
          </div>
          {extra && (
            <p role="alert" className="mt-1 font-semibold text-pretty text-bad">
              {extra}
            </p>
          )}
        </div>
        {children && <div className="-ml-3 flex shrink-0 flex-wrap max-lg:mt-1">{children}</div>}
      </div>
    </div>
  );
}

interface Props {
  /** A key of id.editor.trouble, or "blocked": something that the server never accepts. */
  kind: string;
  /** The first question with something that has to be fixed first, 1 being the first. */
  blocked: { number: number; long: boolean } | null;
  /** The address of this editor, for logging in again. */
  address: string;
  saving: boolean;
  /** Which of the two ways out of a conflict is running, and why it failed. */
  busy: 'copy' | 'newest' | null;
  failed: { way: 'copy' | 'newest'; problem: Problem } | null;
  onFix: () => void;
  onRetry: () => void;
  onCopy: () => void;
  onNewest: () => void;
  /** Other words for the same problems. */
  words?: typeof t.trouble;
}

/** Why the last change is not saved, and what to do about it. */
export function Trouble({ kind, blocked, address, saving, busy, failed, onFix, onRetry, onCopy, onNewest, words = t.trouble }: Props) {
  const fix = blocked && (
    <HostButton onClick={onFix} className={button}>
      {t.fix(blocked.number)}
    </HostButton>
  );
  if (kind === 'blocked') {
    return (
      <Message stop title={t.lead} body={blocked!.long ? t.blockedLong(blocked!.number) : t.blockedOther(blocked!.number)}>
        {fix}
      </Message>
    );
  }
  const { title, body } = words[kind] ?? words.offline;
  const login = (
    <HostLink href={address} target="_blank" className={button}>
      {t.login}
    </HostLink>
  );
  const retry = (label: string) => (
    <HostButton aria-disabled={saving} onClick={onRetry} className={button}>
      {saving ? t.saving : label}
    </HostButton>
  );
  const why = failed?.problem.kind;
  const extra =
    !failed || busy ? null
    : why === 'login_required' || why === 'not_host' ? t.asNewLogin
    : why === 'offline' ? offlineText
    : failed.way === 'newest' ? (why === 'quiz_not_found' ? id.quizzes.missing : t.newestFailed)
    : why === 'quiz_limit' ? t.asNewLimit
    : t.asNewFailed;
  const leaves = kind === 'quiz_changed' || kind === 'quiz_not_found';
  return (
    <Message stop title={`${t.lead} ${title}`} body={body} extra={extra ?? (leaves && blocked ? t.blockedFirst(blocked.number) : null)}>
      {kind === 'offline' || kind === 'failed' || kind === 'not_teacher' ? (
        retry(t.tryNow)
      ) : kind === 'login_required' || kind === 'not_host' ? (
        <>
          {login}
          {retry(t.goOn)}
        </>
      ) : leaves ? (
        <>
          {extra === t.asNewLogin && login}
          {extra === t.asNewLimit && (
            <HostLink href={listAddress} target="_blank" className={button}>
              {t.openList}
            </HostLink>
          )}
          {fix ?? (
            <HostButton aria-disabled={busy !== null} onClick={onCopy} className={button}>
              {busy === 'copy' ? t.saving : t.asNew}
            </HostButton>
          )}
          {kind === 'quiz_changed' && (
            <HostButton aria-disabled={busy !== null} onClick={onNewest} className={button}>
              {busy === 'newest' ? t.opening : t.newest}
            </HostButton>
          )}
        </>
      ) : null}
    </Message>
  );
}
