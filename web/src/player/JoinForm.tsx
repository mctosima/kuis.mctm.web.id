import { Button } from 'konsta/react';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { Desert } from '../Desert';
import { Logo } from '../Logo';
import { PrivacyLink } from '../PrivacyLink';
import { accentFill } from '../shared';
import { id } from '../strings';
import type { StudentIdRequest } from '../types';
import type { Hello } from '../useGame';
import { studentIdAgain, studentIdProblem } from './studentId.ts';

type Join = Extract<Hello, { type: 'join' }>;

const NAME_ERRORS = ['name_invalid', 'name_taken'];
const field = 'w-full rounded-2xl border border-line bg-tile px-4 py-3.5 text-xl text-ink';

interface Props {
  error: string | null;
  /** Set when only the ID number is missing or wrong. */
  ask?: StudentIdRequest;
  last: Hello | null;
  /** Typed before, by a player who is not in yet. */
  studentId?: string;
  onJoin: (hello: Join) => void;
}

export function JoinForm({ error, ask, last, studentId, onJoin }: Props) {
  /** The ID number that was typed when the player went back to the name and code, or null. */
  const [draft, setDraft] = useState<string | null>(null);
  const known = last?.type === 'join' ? last : null;

  if (ask && known && draft === null) {
    return (
      <Shell title={id.join.oneMore}>
        <StudentIdStep error={error} ask={ask} known={known} typed={studentId} onBack={setDraft} onJoin={onJoin} />
      </Shell>
    );
  }
  return (
    <Shell title={id.join.intro}>
      <NameStep
        error={ask ? null : error}
        known={known}
        focus={draft !== null}
        onJoin={(code, name) => onJoin({ type: 'join', code, name, student_id: studentIdAgain(code, known?.code, draft, studentId) })}
      />
    </Shell>
  );
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col">
      <div className="on-sky relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-sky short:pb-20 flat:hidden px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-24">
        <Desert className="absolute inset-x-0 bottom-0 h-46 w-full" />
        <Logo className="relative w-60 text-center short:w-40 short:[&>p]:hidden" />
      </div>
      <div className="relative -mt-6 rounded-t-3xl flat:mt-0 bg-surface">
        <div className="mx-auto max-w-md px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <h1 className="text-3xl font-bold text-balance">{title}</h1>
          {children}
          <PrivacyLink className="mt-2 w-full justify-center" />
        </div>
      </div>
    </main>
  );
}

function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p id="join-error" role="alert" className="text-pretty text-bad">
      {children}
    </p>
  );
}

interface NameStepProps {
  error: string | null;
  known: Join | null;
  /** The player came back to change something. */
  focus: boolean;
  onJoin: (code: string, name: string) => void;
}

function NameStep({ error, known, focus, onJoin }: NameStepProps) {
  const form = useRef<HTMLFormElement>(null);
  const [local, setLocal] = useState<string | null>(null);
  const shown = local ?? error;
  const onName = shown !== null && NAME_ERRORS.includes(shown);
  const asked = new URLSearchParams(location.search).get('kode') ?? '';

  useEffect(() => {
    if (shown || focus) (form.current?.elements.namedItem(onName || !shown ? 'nickname' : 'code') as HTMLInputElement | null)?.focus();
  }, [shown, onName, focus]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const code = String(data.get('code')).replace(/\D/g, '');
    const name = String(data.get('nickname')).trim();
    const problem = code.length !== 6 ? 'code_format' : name === '' ? 'name_invalid' : null;
    setLocal(problem);
    if (!problem) onJoin(code, name);
  };

  const message = shown && <ErrorText>{id.errors[shown] ?? shown}</ErrorText>;

  return (
    <form ref={form} onSubmit={submit} noValidate className="mt-4 space-y-4">
      <div className="space-y-2">
        <label htmlFor="code" className="block font-medium">
          {id.join.code}
        </label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          required
          defaultValue={known?.code ?? asked}
          aria-invalid={Boolean(shown) && !onName}
          aria-describedby={shown && !onName ? 'join-error' : 'code-hint'}
          className={`${field} font-semibold tabular-nums`}
        />
        {shown && !onName ? message : (
          <p id="code-hint" className="text-mute">
            {id.join.codeHint}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <label htmlFor="nickname" className="block font-medium">
          {id.join.name}
        </label>
        <input
          id="nickname"
          name="nickname"
          autoComplete="nickname"
          spellCheck={false}
          maxLength={20}
          required
          defaultValue={known?.name ?? ''}
          aria-invalid={onName}
          aria-describedby={onName ? 'join-error' : undefined}
          className={field}
        />
        {onName && message}
      </div>
      <Button large rounded colors={accentFill} type="submit">
        {id.join.submit}
      </Button>
    </form>
  );
}

interface StudentIdStepProps {
  error: string | null;
  ask: StudentIdRequest;
  known: Join;
  typed?: string;
  onBack: (typed: string) => void;
  onJoin: (hello: Join) => void;
}

function StudentIdStep({ error, ask, known, typed, onBack, onJoin }: StudentIdStepProps) {
  const input = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState<string | null>(null);
  const problem = local ?? error;
  const text = problem === 'student_id_missing' ? id.join.idMissing(ask.label) : problem === 'student_id_too_long' ? id.join.idTooLong(ask.max) : null;

  useEffect(() => input.current?.focus(), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const student_id = input.current?.value ?? '';
    const found = studentIdProblem(student_id, ask);
    setLocal(found);
    if (found) input.current?.focus();
    else onJoin({ type: 'join', code: known.code, name: known.name, student_id });
  };

  return (
    <>
      <div className="mt-1 flex items-center justify-between gap-4">
        <p className="min-w-0 break-words text-mute">{id.join.as(known.name ?? '', known.code)}</p>
        <button type="button" aria-label={id.join.changeLabel} onClick={() => onBack(input.current?.value ?? '')} className="-mr-3 min-h-11 shrink-0 px-3 font-semibold text-accent">
          {id.join.change}
        </button>
      </div>
      <form onSubmit={submit} noValidate autoComplete="off" className="mt-3 space-y-4">
        <div className="space-y-2">
          <label htmlFor="student-id" className="block font-medium break-words">
            {ask.label} {!ask.required && <span className="font-normal text-mute">{id.join.mayBeEmpty}</span>}
          </label>
          {/* No maxLength: it would cut a pasted number off without a word. */}
          <input
            ref={input}
            id="student-id"
            name="student-id"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            required={ask.required}
            defaultValue={typed}
            aria-invalid={text !== null}
            aria-describedby={[text && 'join-error', ask.hint && 'student-id-hint', 'student-id-private'].filter(Boolean).join(' ')}
            className={field}
          />
          {text && <ErrorText>{text}</ErrorText>}
          {ask.hint && (
            <p id="student-id-hint" className="text-pretty break-words text-mute">
              {ask.hint}
            </p>
          )}
          <p id="student-id-private" className="text-pretty text-mute">
            {id.join.idPrivate}
          </p>
        </div>
        <Button large rounded colors={accentFill} type="submit">
          {id.join.submit}
        </Button>
      </form>
    </>
  );
}
