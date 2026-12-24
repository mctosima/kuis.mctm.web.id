import { Button } from 'konsta/react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Desert } from '../Desert';
import { Logo } from '../Logo';
import { PrivacyLink } from '../PrivacyLink';
import { accentFill } from '../shared';
import { id } from '../strings';
import type { Hello } from '../useGame';

const NAME_ERRORS = ['name_invalid', 'name_taken'];

interface Props {
  error: string | null;
  last: Hello | null;
  onJoin: (hello: Hello) => void;
}

export function JoinForm({ error, last, onJoin }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const [local, setLocal] = useState<string | null>(null);
  const shown = local ?? error;
  const onName = shown !== null && NAME_ERRORS.includes(shown);
  const asked = new URLSearchParams(location.search).get('kode') ?? '';

  useEffect(() => {
    if (shown) (form.current?.elements.namedItem(onName ? 'nickname' : 'code') as HTMLInputElement | null)?.focus();
  }, [shown, onName]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const code = String(data.get('code')).replace(/\D/g, '');
    const name = String(data.get('nickname')).trim();
    const problem = code.length !== 6 ? 'code_format' : name === '' ? 'name_invalid' : null;
    setLocal(problem);
    if (!problem) onJoin({ type: 'join', code, name });
  };

  const field = 'w-full rounded-2xl border border-line bg-tile px-4 py-3.5 text-xl text-ink';
  const message = shown && (
    <p id="join-error" role="alert" className="text-pretty text-bad">
      {id.errors[shown] ?? shown}
    </p>
  );

  return (
    <main className="flex min-h-dvh flex-col">
      <div className="on-sky relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-sky short:pb-20 flat:hidden px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-24">
        <Desert className="absolute inset-x-0 bottom-0 h-46 w-full" />
        <Logo className="relative w-60 text-center short:w-40 short:[&>p]:hidden" />
      </div>
      <div className="relative -mt-6 rounded-t-3xl flat:mt-0 bg-surface">
        <div className="mx-auto max-w-md px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <h1 className="text-3xl font-bold text-balance">{id.join.intro}</h1>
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
                defaultValue={last?.code ?? asked}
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
                defaultValue={last?.type === 'join' ? last.name : ''}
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
          <PrivacyLink className="mt-2 w-full justify-center" />
        </div>
      </div>
    </main>
  );
}
