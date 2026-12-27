// Presets: named sets of settings. Applying one copies its values into the quiz, and nothing stays linked.
import { Check, ChevronDown, FilePlus2, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { offlineText, type Problem } from '../../api';
import { cn } from '../../shared';
import { id as words } from '../../strings';
import type { Definition, OwnPreset, PresetList } from '../../types';
import { later } from '../editor/parts';
import { Note } from '../editor/QuestionForm';
import { inTime } from '../editor/saving.ts';
import { HostButton, HostLink, listAddress } from '../HostButton';
import { loginChange } from '../Login';
import { Confirm, Modal } from '../Modal';
import { isActive, isStored, type Values } from './values.ts';

const t = words.settings.presets;
const small = 'px-3! text-accent';

interface Props {
  /** Whose quiz this is. The server refuses the page when somebody else is logged in now. */
  host: number;
  settings: Definition[];
  values: Values;
  /** The settings on the page with a value that the server refused. */
  refused: string[];
  /** The address of this page, for logging in again. */
  address: string;
  /** Somebody logged in or out at this browser: nothing is shown until the server says that it is still the same teacher. What was typed stays. */
  hidden: boolean;
  onHidden: (hidden: boolean) => void;
  onApply: (values: Values, name: string) => void;
  /** Leads to the first of the refused ones. */
  onShow: () => void;
}

const LOGIN = ['login_required', 'not_host', 'other_account'];
/** Another teacher would not find this quiz, so for them it leads to "Kuis saya", which has "Keluar". */
const LoginLink = ({ kind, address, className }: { kind: string; address: string; className?: string }) => {
  const other = kind === 'other_account';
  return (
    <HostLink href={other ? listAddress : address} target="_blank" className={cn(small, className)}>
      {other ? t.switchAccount : t.login}
    </HostLink>
  );
};

/** Which preset the quiz has now, and the button to choose another one. */
export function PresetLine(props: Props) {
  const { host, settings, values, address, hidden, onHidden } = props;
  const [list, setList] = useState<PresetList | null>(null);
  const [failed, setFailed] = useState<Problem['kind'] | null>(null);
  const login = useRef(loginChange());
  const [open, setOpen] = useState(false);
  /** An answer that was asked for before a change is too old. */
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current, asked = loginChange();
    if (asked !== login.current) onHidden(true);
    setFailed(null);
    try {
      const now = await inTime<PresetList>(`/api/presets?host=${host}`);
      if (mine !== turn.current) return;
      login.current = asked;
      setList(now);
      onHidden(false);
    } catch (p) {
      if (mine !== turn.current) return;
      const { kind } = p as Problem;
      setFailed(kind);
      if (kind === 'other_account') { // nothing stays for the next account
        onHidden(true);
        setList(null);
        setOpen(false);
      }
    }
  }, [host, onHidden]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    const check = () => loginChange() !== login.current && void load();
    window.addEventListener('storage', check);
    window.addEventListener('pageshow', check);
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('pageshow', check);
    };
  }, [load]);

  const shown = hidden ? null : list;
  const active = shown && (shown.own.find((p) => isActive(values, settings, p.values))?.name ?? shown.builtin.find((p) => isActive(values, settings, p.values))?.label);
  const button = (text: string, onClick: () => void) => (
    <HostButton id="preset" aria-haspopup={shown ? 'dialog' : undefined} onClick={onClick} className="-mr-3 px-3! text-accent">
      {text}
    </HostButton>
  );
  return (
    <>
      <div data-preset className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 rounded-2xl bg-tile px-4 py-1.5 md:px-5">
        <p role="status" className="min-w-0 flex-1 basis-40 text-lg break-words">
          {!shown && failed ? (t.hidden[failed] ?? t.failed) : (
            <>
              {t.line} <strong className="font-bold">{!shown ? t.loading : (active ?? t.mix)}</strong>
            </>
          )}
        </p>
        {!shown && failed && LOGIN.includes(failed) && <LoginLink kind={failed} address={address} />}
        {shown
          ? button(t.choose, () => {
              setOpen(true);
              void load(); // perhaps changed in another window
            })
          : failed && button(words.host.retry, load)}
      </div>
      {list && (
        <PresetDialog
          {...props}
          open={open && !hidden}
          list={list}
          onList={(change) => {
            turn.current++;
            setList((now) => now && { ...now, own: change(now.own) });
            if (loginChange() !== login.current) void load(); // it was waiting for an answer that is now too old
          }}
          onReload={load}
          onClose={() => {
            setOpen(false);
            later('preset');
          }}
          onApply={(preset, name) => {
            setOpen(false);
            props.onApply(preset, name);
          }}
        />
      )}
    </>
  );
}

interface DialogProps extends Props {
  open: boolean;
  list: PresetList;
  onList: (change: (own: OwnPreset[]) => OwnPreset[]) => void;
  onReload: () => void;
  onClose: () => void;
}

/** After an answer: focuses this one if the focus was in the part that goes away, or is nowhere. A host who went on to another field stays there. */
const moveOn = (from: Element | null | undefined, to: string) => {
  const now = document.activeElement;
  if (!now || now === document.body || from?.contains(now)) later(to);
};
const rowOf = (id: Notice['at']) => document.getElementById(`preset-manage-${id}`)?.closest('li');

/** Beside what it is about: a preset, the list of them, or the form for a new one. */
interface Notice {
  at: number | 'own' | 'new';
  text: string;
  problem?: Problem['kind'];
  /** The name of the preset, for when the dialog is closed. */
  about?: string;
}

/** Also there while the dialog is closed: it keeps what was typed and the change that is on its way, and says on the page when that fails. */
function PresetDialog({ host, settings, values, refused, address, onApply, onShow, open, hidden, list, onList, onReload, onClose }: DialogProps) {
  /** The new preset that is being typed. */
  const [draft, setDraft] = useState({ name: '', forNew: false });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<Notice['at'] | null>(null);
  /** The preset whose actions are shown. */
  const [managed, setManaged] = useState<number | null>(null);
  /** The new names that are being typed, by preset. */
  const [names, setNames] = useState<Record<number, string>>({});
  /** The mark that is on its way, so the box answers at once. */
  const [marking, setMarking] = useState<{ id: number; on: boolean } | null>(null);
  const [asking, setAsking] = useState<{ what: 'replace' | 'delete'; preset: OwnPreset } | null>(null);
  const blocked = refused.length > 0;
  useEffect(() => {
    // It failed while the dialog was closed: the message can be far down.
    if (open && notice?.problem) document.getElementById(`preset-note-${notice.at}`)?.scrollIntoView({ block: 'center' });
  }, [open]); // only on opening

  /** What was said has been seen, unless the answer is still to come. */
  const leave = () => {
    if (busy === null) setNotice(null);
    if (managed !== null && names[managed] === undefined) setManaged(null);
  };
  const close = () => {
    leave();
    onClose();
  };
  const setName = (id: number, name: string | null) =>
    setNames(({ [id]: _, ...others }) => (name === null ? others : { ...others, [id]: name }));
  const explain = ({ kind, problems }: Problem) => {
    if (kind === 'preset_limit') return t.full(list.own_max);
    const labels = [...new Set((problems ?? []).map((p) => settings.find((def) => def.key === p.setting)?.label ?? p.setting))];
    return kind === 'preset_invalid' && labels.length ? t.invalid(labels) : (t.problems[kind] ?? offlineText);
  };
  /** One change at a time. work: gives what to say when it worked. */
  const run = async (at: Notice['at'], about: string, work: () => Promise<Notice>) => {
    if (busy !== null) return;
    setBusy(at);
    setNotice(null);
    try {
      setNotice(await work());
    } catch (p) {
      const problem = p as Problem;
      const gone = problem.kind === 'preset_not_found';
      setNotice({ at: gone ? 'own' : at, text: explain(problem), problem: problem.kind, about });
      if (gone) {
        onList((own) => own.filter((one) => one.id !== at));
        moveOn(rowOf(at), 'own-presets');
      }
      if (['other_account', 'preset_not_found', 'preset_name_taken', 'preset_limit'].includes(problem.kind)) onReload(); // another window changed them
    }
    setBusy(null);
  };
  const put = (preset: OwnPreset) =>
    onList((own) => {
      const others = own.map((one) => (one.id === preset.id ? preset : preset.for_new ? { ...one, for_new: false } : one));
      return others.includes(preset) ? others : [...others, preset];
    });
  const pathOf = (preset: OwnPreset) => `/api/presets/${preset.id}?host=${host}`;
  const change = (preset: OwnPreset, method: 'PUT' | 'PATCH', body: object, say: (now: OwnPreset) => string, then?: () => void) =>
    run(preset.id, preset.name, async () => {
      const now = await inTime<OwnPreset>(pathOf(preset), method, body);
      put(now);
      then?.();
      return { at: preset.id, text: say(now) };
    });
  const remove = (preset: OwnPreset) =>
    run(preset.id, preset.name, async () => {
      await inTime(pathOf(preset), 'DELETE');
      onList((own) => own.filter((one) => one.id !== preset.id));
      moveOn(rowOf(preset.id), 'own-presets'); // its button is gone
      return { at: 'own', text: t.deleted(preset.name) };
    });
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (blocked) return; // Enter works without the button
    void run('new', draft.name.trim(), async () => {
      const made = await inTime<OwnPreset>(`/api/presets?host=${host}`, 'POST', { name: draft.name, values, for_new: draft.forNew });
      put(made);
      setDraft((now) => (now.name === draft.name ? { name: '', forNew: false } : now)); // perhaps already typing the next one
      return { at: 'new', text: t.saved(made.name) };
    });
  };
  const manage = (id: number | null) => {
    setManaged(id);
    setNotice(null);
  };

  const failure = ({ problem }: Notice, text: string) => (
    <>
      <Note blocked>{text}</Note>
      {problem && LOGIN.includes(problem) && <LoginLink kind={problem} address={address} className="ml-4" />}
    </>
  );
  const said = (at: Notice['at']) => (
    <div id={`preset-note-${at}`} role="status" className={cn(notice?.at === at && 'mt-1.5')}>
      {notice?.at === at &&
        (notice.problem ? failure(notice, notice.text) : (
          <p className="flex items-start gap-2 font-medium text-pretty">
            <Check aria-hidden className="mt-0.5 size-5 shrink-0" />
            <span className="min-w-0 break-words">{notice.text}</span>
          </p>
        ))}
      {busy === at && typeof at === 'number' && names[at] === undefined && <p className="mt-1.5 font-medium text-mute">{t.saving}</p>}
    </div>
  );
  const fixFirst = (
    <div>
      <Note blocked>{t.fixFirst(refused.length)}</Note>
      <HostButton onClick={() => (close(), onShow())} className={cn(small, 'ml-4')}>
        {t.show}
      </HostButton>
    </div>
  );
  const field = 'min-h-12 w-full rounded-xl border-2 border-mute/70 bg-surface px-3 text-lg placeholder:text-mute placeholder:opacity-100 aria-invalid:border-bad';
  const badName = (at: Notice['at']) => (notice?.at === at && ['preset_name_invalid', 'preset_name_taken'].includes(notice.problem ?? '')) || undefined;
  const use = (preset: Values, label: string) =>
    isActive(values, settings, preset) ? (
      <p className="ml-auto flex min-h-11 shrink-0 items-center gap-1.5 px-1 font-semibold">
        <Check aria-hidden className="size-5" /> {t.active}
      </p>
    ) : (
      <HostButton aria-label={t.applyLabel(label)} onClick={() => (leave(), onApply(preset, label))} className="ml-auto shrink-0 border-2 border-accent text-accent">
        {t.apply}
      </HostButton>
    );

  const manager = (preset: OwnPreset) => {
    const name = names[preset.id];
    if (name !== undefined) {
      const id = `preset-name-${preset.id}`;
      const cancel = () => {
        setName(preset.id, null);
        setNotice(null);
        later(`preset-manage-${preset.id}`);
      };
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void change(preset, 'PATCH', { name }, (now) => t.renamed(now.name), () => {
              const input = document.getElementById(id) as HTMLInputElement | null; // not there while the dialog is closed
              if (input?.value === name) moveOn(input.form, `preset-manage-${preset.id}`);
              setNames(({ [preset.id]: typed, ...others }) => (typed === undefined || typed === name ? others : { ...others, [preset.id]: typed })); // perhaps already typing another one
            });
          }}
        >
          <label htmlFor={id} className="block font-semibold">
            {t.newName}
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <input
              id={id} value={name} maxLength={list.name_max} autoComplete="off" autoFocus aria-required aria-invalid={badName(preset.id)} aria-describedby={`preset-note-${preset.id}`}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setName(preset.id, event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                event.preventDefault(); // only this field, not the whole dialog
                cancel();
              }}
              className={cn(field, 'min-w-0 flex-1 basis-48')}
            />
            <div className="flex">
              <HostButton type="submit" aria-disabled={busy !== null} className="text-accent">
                {busy === preset.id ? t.saving : t.saveName}
              </HostButton>
              <HostButton onClick={cancel}>{words.host.cancel}</HostButton>
            </div>
          </div>
        </form>
      );
    }
    return (
      <>
        <Tick
          label={t.forNew} help={t.forNewHelp} id={`preset-new-${preset.id}`} checked={marking?.id === preset.id ? marking.on : preset.for_new}
          onChange={(on) => {
            if (busy !== null) return;
            setMarking({ id: preset.id, on });
            void change(preset, 'PATCH', { for_new: on }, (now) => (on ? t.marked(now.name) : t.unmarked)).then(() => setMarking(null));
          }}
        />
        <div className="-ml-3 flex flex-wrap">
          {!blocked && !isStored(values, settings, preset.values) && (
            <HostButton aria-disabled={busy !== null} onClick={() => busy === null && setAsking({ what: 'replace', preset })} className={small}>
              {t.replace}
            </HostButton>
          )}
          <HostButton onClick={() => (setName(preset.id, preset.name), setNotice(null))} className={small}>
            {t.rename}
          </HostButton>
          <HostButton aria-disabled={busy !== null} onClick={() => busy === null && setAsking({ what: 'delete', preset })} className="px-3! text-bad">
            {t.delete}
          </HostButton>
        </div>
        {blocked && fixFirst}
      </>
    );
  };

  return (
    <>
      <div id="preset-failed" role="status" className={cn(!open && !hidden && notice?.problem && 'mt-1.5 px-4 md:px-5')}>
        {!open && !hidden && notice?.problem && failure(notice, t.about(notice.about ?? '', notice.text))}
      </div>
      {open && (
        <Modal label={t.title} sheet onClose={close}>
          <div className="sticky top-0 z-10 flex min-h-16 items-center justify-between gap-3 border-b border-line bg-tile px-5 md:px-7">
            <h2 className="text-2xl font-bold">{t.title}</h2>
            <HostButton aria-label={t.close} onClick={close} className="-mr-2.5 size-11 px-0!">
              <X aria-hidden className="size-6" />
            </HostButton>
          </div>
          <div className="px-5 pt-3 pb-[max(1.75rem,env(safe-area-inset-bottom))] md:px-7">
            <p className="text-pretty text-mute">{t.intro}</p>

            <Heading>{t.builtin}</Heading>
            <ul className="divide-y divide-line">
              {list.builtin.map((preset) => (
                <li key={preset.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <h4 className="text-lg font-semibold">{preset.label}</h4>
                    <p className="text-pretty text-mute">{preset.help}</p>
                  </div>
                  {use(preset.values, preset.label)}
                </li>
              ))}
            </ul>

            <Heading id="own-presets">{t.own}</Heading>
            {said('own')}
            {list.own.length === 0 && <p className="mt-1 text-pretty text-mute">{t.none}</p>}
            <ul className="divide-y divide-line">
              {list.own.map((preset) => (
                <li key={preset.id} data-own={preset.name} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0 flex-1 basis-48">
                      <h4 className="text-lg font-semibold break-words">{preset.name}</h4>
                      {preset.for_new && (
                        <p className="flex items-center gap-1.5 text-mute">
                          <FilePlus2 aria-hidden className="size-4 shrink-0" /> {t.isForNew}
                        </p>
                      )}
                    </div>
                    <div className="ml-auto flex items-center gap-1">
                      <HostButton
                        id={`preset-manage-${preset.id}`}
                        aria-label={t.manageLabel(preset.name)}
                        aria-expanded={managed === preset.id}
                        aria-controls={`preset-actions-${preset.id}`}
                        onClick={() => manage(managed === preset.id ? null : preset.id)}
                        className={small}
                      >
                        {t.manage} <ChevronDown aria-hidden className={cn('size-5', managed === preset.id && 'rotate-180')} />
                      </HostButton>
                      {use(preset.values, preset.name)}
                    </div>
                  </div>
                  <div id={`preset-actions-${preset.id}`} hidden={managed !== preset.id} className="mt-2 rounded-xl bg-bar/50 px-3 py-2">
                    {managed === preset.id && manager(preset)}
                  </div>
                  {said(preset.id)}
                </li>
              ))}
            </ul>

            <Heading>{t.saveTitle}</Heading>
            <form onSubmit={add} className="mt-1">
              <label htmlFor="preset-name" className="block font-semibold">
                {t.name}
              </label>
              <input
                id="preset-name" value={draft.name} maxLength={list.name_max} placeholder={t.nameHint} autoComplete="off" aria-required aria-invalid={badName('new')} aria-describedby="preset-note-new"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                className={cn(field, 'mt-1.5')}
              />
              <Tick label={t.forNew} help={t.forNewHelp} id="preset-new" checked={draft.forNew} onChange={(forNew) => setDraft({ ...draft, forNew })} />
              {blocked ? fixFirst : (
                <HostButton primary type="submit" aria-disabled={busy !== null} className="mt-2">
                  {busy === 'new' ? t.saving : t.save}
                </HostButton>
              )}
              {said('new')}
            </form>
          </div>
          {asking && (
            <Confirm
              title={(asking.what === 'delete' ? t.deleteTitle : t.replaceTitle)(asking.preset.name)}
              body={asking.what === 'replace' ? t.replaceBody : asking.preset.for_new ? t.deleteForNew : t.deleteBody}
              action={asking.what === 'delete' ? t.delete : t.replace}
              onClose={() => {
                setAsking(null);
                later(`preset-manage-${asking.preset.id}`);
              }}
              onConfirm={() => void (asking.what === 'delete' ? remove(asking.preset) : change(asking.preset, 'PUT', { values }, (now) => t.replaced(now.name)))}
            />
          )}
        </Modal>
      )}
    </>
  );
}

const Heading = ({ id, children }: { id?: string; children: ReactNode }) => (
  <h3 id={id} tabIndex={id ? -1 : undefined} className="mt-6 text-xl font-bold text-balance">
    {children}
  </h3>
);

function Tick({ id, label, help, checked, onChange }: { id: string; label: string; help: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="py-1">
      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 font-medium">
        <input type="checkbox" id={id} checked={checked} aria-describedby={`${id}-help`} onChange={(event) => onChange(event.target.checked)} className="size-6 shrink-0 accent-accent" />
        {label}
      </label>
      <p id={`${id}-help`} className="ml-8.5 text-pretty text-mute">
        {help}
      </p>
    </div>
  );
}
