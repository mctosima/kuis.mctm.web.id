import { HostButton } from '@app/host/HostButton';
import { Logo } from '@app/Logo';
import { ChevronLeft, PencilLine } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Modal } from '@app/host/Modal';
import { TITLE, unfinished } from './data.ts';
import { check } from './logic.ts';
import { summary } from './words.ts';

const link = 'text-accent hover:underline';

/** "Kuis saya", with the two things the editor adds: "Edit soal" and what is unfinished. */
export function Quizzes({ onEdit, onCreate, onStart }: { onCreate: (title: string) => void; onEdit: (scenario: 'normal' | 'draft' | 'empty') => void; onStart: (finished: boolean) => void }) {
  const [creating, setCreating] = useState(false);
  const rows = [
    { title: TITLE, line: '6 soal', unfinished: 2, scenario: 'draft' },
    { title: 'Kuis Pembuka Struktur Data', line: '6 soal', unfinished: 0, scenario: 'normal' },
    { title: 'Ulangan Rekursi', line: 'Belum ada soal', unfinished: 0, scenario: 'empty' },
  ] as const;
  return (
    <main className="mx-auto max-w-5xl px-6 pt-8 pb-16 sm:pt-20">
      <Logo className="w-40 [&>p]:hidden" />
      <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <h1 className="text-5xl font-bold text-balance">Kuis saya</h1>
        <HostButton primary onClick={() => setCreating(true)} className="min-h-12 px-6 text-lg">
          Buat kuis
        </HostButton>
      </div>
      <ul className="mt-10 divide-y divide-line overflow-hidden rounded-3xl bg-tile">
        {rows.map((row) => (
          <li key={row.title} className="flex flex-wrap items-center gap-x-4 px-6 py-4">
            <div className="min-w-0 flex-1 basis-80">
              <Link onClick={() => (row.scenario === 'empty' ? onEdit('empty') : onStart(row.scenario === 'normal'))} className="inline-block max-w-full py-1 text-2xl font-semibold break-words text-accent hover:underline">
                {row.title}
              </Link>
              <p className="text-lg text-mute tabular-nums">{row.line}</p>
              {row.unfinished > 0 && (
                <p className="flex items-center gap-2 text-lg font-medium text-accent">
                  <PencilLine aria-hidden className="size-5 shrink-0" /> {`${row.unfinished} soal belum selesai`}
                </p>
              )}
            </div>
            <div className="-mx-5 flex flex-wrap">
              <HostButton onClick={() => onEdit(row.scenario)}>{row.scenario === 'empty' ? 'Tulis soal' : 'Edit soal'}</HostButton>
              <HostButton>Ganti nama</HostButton>
              <HostButton>Duplikat</HostButton>
              <HostButton className="text-bad">Hapus</HostButton>
            </div>
          </li>
        ))}
      </ul>
      {creating && (
        <Modal label="Buat kuis" onClose={() => setCreating(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get('title')).trim();
              if (title) onCreate(title);
            }}
          >
            <h2 className="text-2xl font-bold">Buat kuis</h2>
            <label htmlFor="title" className="mt-5 block text-lg font-semibold">
              Judul kuis
            </label>
            <input id="title" name="title" required autoFocus maxLength={100} autoComplete="off" className="mt-2 min-h-12 w-full rounded-xl border-2 border-line bg-surface px-4 text-xl" />
            <div className="mt-6 flex justify-end gap-2">
              <HostButton onClick={() => setCreating(false)}>Batal</HostButton>
              <HostButton primary type="submit">
                Buat dan tulis soal
              </HostButton>
            </div>
          </form>
        </Modal>
      )}
    </main>
  );
}

/** The start page of a quiz that is not finished. */
export function Start({ finished, onEdit, onList }: { finished: boolean; onEdit: () => void; onList: () => void }) {
  const wrong = finished ? [] : unfinished.flatMap((q, i) => (check(q).length ? [{ n: i + 1, text: summary(q)!.text }] : []));
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-center px-6 py-12 md:px-8">
      <Logo className="w-40 [&>p]:hidden" />
      <Link onClick={onList} className="mt-6 inline-flex min-h-11 items-center gap-1 self-start text-xl font-semibold text-accent hover:underline">
        <ChevronLeft aria-hidden className="-ml-1 size-6" /> Kuis saya
      </Link>
      <h1 className="mt-2 text-4xl font-bold break-words text-balance md:text-6xl">{TITLE}</h1>
      {finished ? (
        <>
          <p className="mt-4 text-2xl text-pretty">6 soal, diawali satu soal pemanasan. 30 detik per soal. Menjawab cepat tidak menambah poin.</p>
          <p className="mt-6 text-lg text-mute">Aturan dan tabel poin tetap tampil di sini seperti sekarang.</p>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <HostButton primary className="min-h-14 px-8 text-xl">
              Buka ruang tunggu
            </HostButton>
            <HostButton onClick={onEdit} className="min-h-14 text-xl text-accent">
              Edit soal
            </HostButton>
          </div>
        </>
      ) : (
        <>
          <p className="mt-4 text-2xl text-pretty">{`Kuis ini belum bisa dimainkan. ${wrong.length} dari 6 soal belum selesai.`}</p>
          <ul className="mt-6 divide-y divide-line rounded-3xl bg-tile px-6">
            {wrong.map(({ n, text }) => (
              <li key={n} className="flex flex-wrap gap-x-6 py-4 text-xl">
                <span className="w-20 font-semibold tabular-nums">{`Soal ${n}`}</span>
                <span className="text-pretty">{text}</span>
              </li>
            ))}
          </ul>
          <HostButton primary onClick={onEdit} className="mt-10 min-h-14 self-start px-8 text-xl">
            Lengkapi soal
          </HostButton>
        </>
      )}
    </main>
  );
}

function Link({ onClick, className, children }: { onClick: () => void; className?: string; children: ReactNode }) {
  return (
    <a
      href="#"
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
      className={className ?? link}
    >
      {children}
    </a>
  );
}
