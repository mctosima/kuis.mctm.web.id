import { Desert } from '@app/Desert';
import { HostButton } from '@app/host/HostButton';
import { Confirm, Modal } from '@app/host/Modal';
import { cn } from '@app/shared';
import { Check, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, LoaderCircle, Plus, Undo2, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { complete, newest, TITLE, tooLong, typed, unfinished } from './data.ts';
import { check, emptyQuestion, isBlank, isDraft, limits, move, type Question, type QuestionType, removeOption, restoreOption, startOptions, types } from './logic.ts';
import { QuestionForm } from './QuestionForm';
import { QuestionList } from './QuestionList';
import { type Answer, useAutosave } from './useAutosave';

export type Scenario = 'normal' | 'empty' | 'draft' | 'conflict' | 'offline' | 'login' | 'blocked';
export interface Entry {
  key: number;
  q: Question;
  /** Just added and still open: it is not blamed for being empty. */
  fresh?: boolean;
  /** The options of the other type, so trying a type out loses nothing. */
  other?: Pick<Question, 'options' | 'correct'>;
}
export const isFresh = (entry: Entry) => entry.fresh === true;

type Removed = { name: string } & ({ kind: 'question'; entry: Entry; index: number } | { kind: 'option'; key: number; index: number; text: string; correct: boolean });

let lastKey = 0;
const entries = (list: Question[]): Entry[] => list.map((q) => ({ key: ++lastKey, q }));
/** What is sent. A new question that nobody touched is not worth a draft yet. */
const content = (list: Entry[]) => JSON.stringify(list.filter((e) => !(e.fresh && isBlank(e.q))).map(({ q }) => q));
const quote = (text: string, empty: string) => {
  const all = [...text.trim().replace(/\s+/g, ' ')];
  return all.length ? `“${all.slice(0, 40).join('')}${all.length > 40 ? '…' : ''}”` : empty;
};
const begin: Record<Scenario, Question[]> = { normal: complete, empty: [], draft: unfinished, conflict: typed, offline: typed, login: typed, blocked: tooLong };

export function Editor({ scenario, name = TITLE, preview, onLeave }: { scenario: Scenario; name?: string; preview: boolean; onLeave: () => void }) {
  const [list, setList] = useState(() => entries(begin[scenario]));
  const [title, setTitle] = useState(name);
  const [open, setOpen] = useState<number | null>(() => (scenario === 'blocked' ? list[2] : list[0])?.key ?? null);
  /** On a phone the list and the question are two screens. */
  const [inside, setInside] = useState(false);
  const [removed, setRemoved] = useState<Removed[]>([]);
  const [told, setTold] = useState('');
  const [dialog, setDialog] = useState<'newest' | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [said, setSaid] = useState('');
  const box = useRef<HTMLDivElement>(null);

  const index = list.findIndex((e) => e.key === open);
  const entry = list[index];
  const missing = list.filter((e) => !e.fresh && check(e.q).length > 0).length;
  const tooLongAt = list.findIndex(({ q }) => check(q).some((i) => !isDraft(i)));

  // The fake server. While offline it answers the second attempt, so waiting also works.
  const server = useRef({ mood: scenario, attempts: 0, log: [] as { at: number; content: string }[] });
  (window as unknown as { server: unknown }).server = server.current;
  const auto = useAutosave(content(list), {
    start: {
      stored: ['conflict', 'offline', 'login', 'blocked'].includes(scenario) ? JSON.stringify(complete) : content(list),
      stop: scenario === 'conflict' || scenario === 'offline' || scenario === 'login' ? scenario : null,
    },
    blocked: tooLongAt >= 0,
    send: async (sent): Promise<Answer> => {
      const now = server.current;
      now.log.push({ at: performance.now(), content: sent });
      await new Promise((done) => setTimeout(done, 700));
      if (now.mood === 'conflict') return 'conflict';
      if (now.mood === 'offline' && ++now.attempts < 2) return 'offline';
      now.mood = 'normal';
      return 'saved';
    },
  });
  const trouble = !auto.dirty ? null : auto.stop === 'conflict' || auto.stop === 'login' ? auto.stop : tooLongAt >= 0 ? 'blocked' : auto.failures > 0 ? 'offline' : null;

  useEffect(() => {
    if (!auto.dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [auto.dirty]);
  // A phone may never come back to a page in the background.
  useEffect(() => {
    const hide = () => document.hidden && auto.flush();
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  });
  // The last change is saved before the page is left.
  useEffect(() => {
    if (leaving && !auto.dirty) onLeave();
  }, [leaving, auto.dirty, onLeave]);
  // The back button of a phone goes from the question to the list.
  useEffect(() => {
    const back = () => setInside(false);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  const later = (id: string) => setTimeout(() => document.getElementById(id)?.focus({ preventScroll: id === 'undo' }));

  const show = (key: number) => {
    setList((now) => now.map((e) => (e.fresh && e.key !== key ? { ...e, fresh: false } : e)));
    setOpen(key);
    auto.flush();
    if (!inside) {
      if (matchMedia('(width < 48rem)').matches) history.pushState('question', '');
      setInside(true);
    }
    setTimeout(() => window.scrollTo(0, 0));
  };
  const toList = () => {
    setList((now) => now.map((e) => ({ ...e, fresh: false })));
    auto.flush();
    if (history.state === 'question') history.back();
    else setInside(false);
    if (open !== null) later(`row-${open}`);
  };
  const change = (key: number, next: (e: Entry) => Entry) => {
    setList((now) => now.map((e) => (e.key === key ? next(e) : e)));
    setTold('');
  };
  const add = () => {
    if (list.length >= limits.questions) return;
    const key = ++lastKey;
    setList((now) => [...now, { key, q: emptyQuestion(), fresh: true }]);
    show(key);
    later('q-text');
  };
  const reorder = (from: number, to: number) => {
    setList((now) => move(now, from, to));
    setSaid(`Soal ${from + 1} pindah ke urutan ${to + 1} dari ${list.length}.`);
  };
  const setType = (type: QuestionType) =>
    entry && type !== entry.q.type && change(entry.key, (e) => ({ ...e, q: { ...e.q, type, ...(e.other ?? { options: startOptions(type), correct: 0 }) }, other: { options: e.q.options, correct: e.q.correct } }));

  const removeQuestion = () => {
    const next = list[index + 1] ?? list[index - 1];
    setRemoved((all) => [...all, { kind: 'question', entry, index, name: `Soal ${index + 1}, ${quote(entry.q.text, 'masih kosong')},` }]);
    setList((now) => now.filter((e) => e.key !== entry.key));
    setOpen(next?.key ?? null);
    if (!next && inside) toList();
    later('undo');
  };
  const dropOption = (i: number) => {
    const text = entry.q.options[i];
    setRemoved((all) => [...all, { kind: 'option', key: entry.key, index: i, text, correct: entry.q.correct === i + 1, name: `Pilihan ${quote(text, 'kosong')}` }]);
    change(entry.key, (e) => ({ ...e, q: removeOption(e.q, i) }));
    later('undo');
  };
  const last = removed.at(-1);
  const home = last?.kind === 'option' ? list.find((e) => e.key === last.key) : undefined;
  const full = last?.kind === 'option' && (!home || home.q.options.length >= types[home.q.type].max);
  const undo = () => {
    if (!last || full) return;
    if (last.kind === 'question') {
      setList((now) => now.toSpliced(last.index, 0, { ...last.entry, fresh: false }));
      show(last.entry.key);
    } else {
      change(last.key, (e) => ({ ...e, q: restoreOption(e.q, last.index, last.text, last.correct) }));
      if (last.key !== open) show(last.key);
    }
    setRemoved((all) => all.slice(0, -1));
    setSaid('Dikembalikan.');
    later(last.kind === 'question' ? 'q-title' : 'q-options');
  };
  const lostCorrect = entry !== undefined && entry.q.correct === 0 && removed.some((r) => r.kind === 'option' && r.key === entry.key && r.correct);

  /** Opens a question at the first field that needs attention. */
  const goTo = (at: number) => {
    const target = list[at];
    show(target.key);
    const issues = check(target.q);
    const issue = issues.find((i) => !isDraft(i)) ?? issues[0];
    const id = issue?.option ? `q-option-${issue.option}` : issue?.code.startsWith('explanation') ? 'q-explanation' : 'q-text';
    setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ block: 'center' });
      document.getElementById(id)?.focus({ preventScroll: true });
    }, 30);
  };

  const saveAsNew = () => {
    server.current.mood = 'normal';
    const copy = [...`Salinan ${title}`].slice(0, 100).join('');
    setTitle(copy);
    auto.now();
    setTold(`Tulisanmu sekarang ada di kuis baru, “${copy}”. Kuis yang lama tidak berubah.`);
  };
  const loadNewest = () => {
    server.current.mood = 'normal';
    const next = entries(newest);
    setList(next);
    setOpen(next[0].key);
    setRemoved([]);
    auto.replace(content(next));
    setTold('Ini versi terbaru dari jendela lain. Kamu bisa lanjut mengubahnya di sini.');
  };
  const leave = () => {
    if (!auto.dirty) return onLeave();
    setLeaving(true);
    auto.flush();
  };

  const pill = 'rounded-full bg-tile px-3 py-1.5';
  const status = trouble ? (
    <button type="button" onClick={() => (window.scrollTo(0, 0), box.current?.focus())} className={cn('inline-flex min-h-11 items-center gap-2 font-semibold text-bad', pill)}>
      <CircleAlert aria-hidden className="size-5 shrink-0" /> Belum tersimpan
    </button>
  ) : list.length === 0 && !auto.dirty ? null : (
    <p id="status" className={cn('inline-flex items-center gap-2 text-mute', pill)}>
      {auto.dirty ? <LoaderCircle aria-hidden className="size-5 shrink-0" /> : <Check aria-hidden className="size-5 shrink-0" />}
      {auto.dirty ? 'Menyimpan…' : 'Tersimpan'}
    </p>
  );
  const link = 'inline-flex min-h-11 items-center gap-1 rounded-lg pr-2 text-lg font-semibold whitespace-nowrap text-accent';
  const addButton =
    list.length < limits.questions ? (
      <HostButton primary onClick={add} className="w-full">
        <Plus aria-hidden className="size-5" /> Tambah soal
      </HostButton>
    ) : (
      <p className="py-2 text-mute">{`Sudah ${limits.questions} soal, paling banyak untuk satu kuis.`}</p>
    );

  return (
    <div data-scroll className="relative isolate min-h-dvh bg-sky">
      {/* Beside the board it stays in view. On a phone it ends the page, so that no text comes to stand in front of a cactus. */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-72 overflow-hidden md:fixed md:inset-0 md:h-auto flat:hidden">
        <Desert sun={420} className="absolute inset-x-0 bottom-0 h-36 w-full md:h-[30vh]" />
      </div>
      <header className="sky-ink sticky top-0 z-20 bg-sky">
        <div className="mx-auto flex min-h-16 max-w-[76rem] items-center justify-between gap-3 px-4 md:px-6">
          {inside && (
            <button type="button" onClick={toList} className={cn(link, '-ml-1.5 md:hidden')}>
              <ChevronLeft aria-hidden className="size-6 shrink-0" /> Semua soal
            </button>
          )}
          <a
            href="#kuis-saya"
            onClick={(e) => {
              e.preventDefault();
              leave();
            }}
            className={cn(link, '-ml-1.5 hover:underline', inside && 'max-md:hidden')}
          >
            <ChevronLeft aria-hidden className="size-6 shrink-0" /> Kuis saya
          </a>
          {status}
        </div>
      </header>

      <p role="status" className="sr-only">
        {said}
      </p>
      <div ref={box} tabIndex={-1} className={cn('md:mx-6 md:rounded-2xl xl:mx-auto xl:max-w-[73rem]', (trouble || told) && 'bg-tile px-4 py-4 md:px-6')}>
        {!trouble && told && <Message title={told} />}
        {trouble === 'blocked' && (
          <Message stop title="Perubahan terakhir belum tersimpan." body={`Ada tulisan yang terlalu panjang di soal ${tooLongAt + 1}. Semua perubahan disimpan lagi begitu tulisan itu dipendekkan.`}>
            <HostButton onClick={() => goTo(tooLongAt)} className="px-3! text-accent">{`Perbaiki soal ${tooLongAt + 1}`}</HostButton>
          </Message>
        )}
        {trouble === 'offline' && (
          <Message stop title="Perubahan terakhir belum tersimpan. Server Khuizzz tidak menjawab." body="Tulisanmu aman selama halaman ini terbuka. Kamu bisa terus menulis, dan Khuizzz mencoba lagi sendiri.">
            <HostButton aria-disabled={auto.saving} onClick={auto.now} className="px-3! text-accent">
              {auto.saving ? 'Menyimpan…' : 'Coba sekarang'}
            </HostButton>
          </Message>
        )}
        {trouble === 'login' && (
          <Message stop title="Perubahan terakhir belum tersimpan. Sesi masukmu sudah berakhir." body="Tulisanmu masih ada di halaman ini. Masuk lagi di tab baru, lalu kembali ke sini dan lanjutkan menyimpan.">
            <HostButton onClick={() => setSaid('Di aplikasi asli, tombol ini membuka tab baru.')} className="px-3! text-accent">
              Masuk di tab baru
            </HostButton>
            <HostButton onClick={auto.now} className="px-3! text-accent">
              Lanjutkan menyimpan
            </HostButton>
          </Message>
        )}
        {trouble === 'conflict' && (
          <Message stop title="Perubahan terakhir belum tersimpan. Kuis ini sudah diubah di jendela lain." body="Tulisanmu masih ada di halaman ini. Simpan sebagai kuis baru supaya keduanya aman, atau buka versi terbaru dan tinggalkan tulisanmu.">
            <HostButton onClick={saveAsNew} className="px-3! text-accent">
              Simpan sebagai kuis baru
            </HostButton>
            <HostButton onClick={() => setDialog('newest')} className="px-3! text-accent">
              Buka versi terbaru
            </HostButton>
          </Message>
        )}
      </div>

      {list.length === 0 ? (
        <main className="sky-ink mx-auto max-w-[76rem] px-4 pt-10 pb-60 md:px-6 md:pt-20">
          <h1 className="max-w-[20ch] text-4xl font-bold break-words text-balance md:text-5xl">{title}</h1>
          <p className="mt-4 max-w-[40ch] text-xl text-pretty">Kuis ini belum punya soal. Yang kamu tulis langsung tersimpan sendiri.</p>
          <HostButton primary id="first" onClick={add} className="mt-8 min-h-14 px-8 text-xl">
            Tulis soal pertama
          </HostButton>
        </main>
      ) : (
        <main
          className={cn(
            'mx-auto max-w-[76rem] md:grid md:grid-cols-[16rem_minmax(0,1fr)] md:items-start md:gap-6 md:px-6 md:pt-6 lg:gap-8',
            preview ? 'xl:grid-cols-[17rem_minmax(0,1fr)_15rem]' : 'xl:grid-cols-[19rem_minmax(0,1fr)]',
          )}
        >
          <nav
            aria-label="Daftar soal"
            className={cn('relative flex flex-col max-md:px-4 max-md:pb-60 md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)]', inside && 'max-md:hidden')}
          >
            <div className="sky-ink pt-4 pb-4 md:pt-0">
              <h1 className="text-3xl leading-tight font-extrabold break-words text-balance">{title}</h1>
              <p className="mt-1 font-medium text-pretty">
                {`${list.length} soal`}
                {missing > 0 && `, ${missing} belum selesai. Kuis belum bisa dimainkan.`}
              </p>
            </div>
            {/* The post of the signpost. */}
            <div aria-hidden className="relative -z-10 max-md:hidden">
              <div className="absolute -top-2 left-32 h-[200vh] w-4 bg-cactus" />
            </div>
            <div data-scroll className="min-h-0 overscroll-contain md:-mx-1 md:overflow-y-auto md:px-1 md:py-1">
              <QuestionList list={list} open={open} onOpen={show} onMove={reorder} />
            </div>
            <div className="night pt-3">{addButton}</div>
          </nav>

          {entry && (
            <div className={cn('min-w-0', !inside && 'max-md:hidden')}>
              <section aria-labelledby="q-title" className="border-ground bg-surface px-4 pb-32 max-md:min-h-[85dvh] max-md:rounded-t-3xl max-md:border-t-8 max-md:pt-4 md:rounded-3xl md:border-8 md:p-6 lg:p-8">
                <div onBlur={auto.flush}>
                  <QuestionForm
                    key={entry.key}
                    question={entry.q}
                    index={index}
                    total={list.length}
                    quiet={isFresh(entry)}
                    lostCorrect={lostCorrect}
                    onChange={(q) => change(entry.key, (e) => ({ ...e, q }))}
                    onType={setType}
                    onRemoveOption={dropOption}
                    onMove={(to) => reorder(index, to)}
                    onDelete={removeQuestion}
                  />
                  <div className="mt-8 flex justify-end md:hidden">
                    {index < list.length - 1 ? (
                      <HostButton onClick={() => show(list[index + 1].key)} className="-mr-3 px-3! text-accent">
                        Soal berikutnya <ChevronRight aria-hidden className="size-5" />
                      </HostButton>
                    ) : (
                      <HostButton onClick={add} className="-mr-3 px-3! text-accent">
                        <Plus aria-hidden className="size-5" /> Tambah soal
                      </HostButton>
                    )}
                  </div>
                </div>
              </section>
              {/* The posts of the billboard. */}
              <div aria-hidden className="flex h-44 justify-between px-[14%] max-md:hidden">
                <div className="w-6 bg-cactus" />
                <div className="w-6 bg-cactus" />
              </div>
            </div>
          )}

          {preview && entry && (
            <aside aria-label="Catatan rancangan" className="sticky top-24 hidden xl:block">
              <p className="rounded-2xl bg-surface p-5 text-pretty text-mute">Pratinjau HP nanti tampil di sini (K-076).</p>
            </aside>
          )}
        </main>
      )}

      {last && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="night pointer-events-auto flex max-w-full items-center gap-1 rounded-2xl bg-cactus py-1.5 pr-1.5 pl-5 shadow-xl ring-1 ring-line">
            <p role="status" className="min-w-0 pr-2 break-words">
              {`${last.name} dihapus.`}
              {full && ' Untuk mengembalikannya, kurangi satu pilihan dulu.'}
            </p>
            <HostButton id="undo" aria-disabled={full} onClick={undo} className="px-3! text-accent">
              <Undo2 aria-hidden className="size-5" /> Kembalikan
            </HostButton>
            <HostButton
              aria-label="Tutup pemberitahuan"
              onClick={() => {
                setRemoved([]);
                later('q-title');
              }}
              className="size-11 shrink-0 px-0!"
            >
              <X aria-hidden className="size-5" />
            </HostButton>
          </div>
        </div>
      )}

      {dialog === 'newest' && (
        <Confirm title="Buka versi terbaru?" body="Perubahan yang belum tersimpan di halaman ini hilang." action="Buang perubahanku" onClose={() => setDialog(null)} onConfirm={loadNewest} />
      )}
      {leaving && trouble && (
        <Modal label="Perubahan terakhir belum tersimpan" alert onClose={() => setLeaving(false)}>
          <h2 className="text-2xl font-bold text-balance">Perubahan terakhir belum tersimpan</h2>
          <p className="mt-2 text-lg text-pretty">Kalau keluar sekarang, perubahan itu hilang.</p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse">
            <HostButton primary onClick={() => setLeaving(false)}>
              Tetap di sini
            </HostButton>
            <HostButton onClick={onLeave} className="text-bad">
              Keluar tanpa menyimpan
            </HostButton>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Message({ stop, title, body, children }: { stop?: boolean; title: string; body?: ReactNode; children?: ReactNode }) {
  const Icon = stop ? CircleAlert : CircleCheck;
  return (
    <div className="flex items-start gap-3">
      <Icon aria-hidden className={cn('mt-0.5 size-6 shrink-0', stop && 'text-bad')} />
      <div className="min-w-0 flex-1 lg:flex lg:items-center lg:justify-between lg:gap-6">
        <div role={stop ? 'alert' : 'status'} className="max-w-[75ch]">
          <p className="text-lg font-semibold text-pretty">{title}</p>
          {body && <p className="text-pretty">{body}</p>}
        </div>
        {children && <div className="-ml-3 flex shrink-0 flex-wrap max-lg:mt-1">{children}</div>}
      </div>
    </div>
  );
}
