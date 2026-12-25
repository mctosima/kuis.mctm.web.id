import { cn, Letter } from '@app/shared';
import { HostButton } from '@app/host/HostButton';
import { letter } from '@app/strings';
import { ArrowDown, ArrowUp, Check, CircleAlert, PencilLine, Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { check, isDraft, length, limits, type Question, type QuestionType, types } from './logic.ts';
import { explain } from './words.ts';

/** The two types look like one switch. */
const kind =
  'flex min-h-11 cursor-pointer items-center rounded-lg px-4 has-checked:bg-ground has-checked:font-semibold has-checked:text-ember dark:has-checked:bg-accent dark:has-checked:text-on-accent has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent';
const number = new Intl.NumberFormat('id-ID');
const field = 'block w-full resize-none rounded-xl field-sizing-content placeholder:text-mute placeholder:opacity-100';

/** Two looks: something is still missing, or this can never be saved. Each has its own icon and words. */
export function Note({ id, blocked, children }: { id?: string; blocked?: boolean; children: ReactNode }) {
  const Icon = blocked ? CircleAlert : PencilLine;
  return (
    <span id={id} className={cn('flex items-start gap-2 text-base font-medium text-pretty', blocked ? 'text-bad' : 'text-accent')}>
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span className="min-w-0">{children}</span>
    </span>
  );
}

function Counter({ text, limit }: { text: string; limit: number }) {
  const n = length(text);
  if (n < limit * 0.8 || n > limit) return null; // over the limit, the note says it
  return <p className="mt-1 text-mute tabular-nums">{`${number.format(n)} dari ${number.format(limit)} karakter`}</p>;
}

interface Props {
  question: Question;
  index: number;
  total: number;
  /** A question that was just added is not blamed for being empty. */
  quiet: boolean;
  /** The option that was marked correct has been removed. */
  lostCorrect: boolean;
  onChange: (next: Question) => void;
  onType: (type: QuestionType) => void;
  onRemoveOption: (index: number) => void;
  onMove: (to: number) => void;
  onDelete: () => void;
}

export function QuestionForm({ question: q, index, total, quiet, lostCorrect, onChange, onType, onRemoveOption, onMove, onDelete }: Props) {
  const issues = check(q).filter((i) => !quiet || !isDraft(i));
  const find = (codes: string[], option?: number) => issues.find((i) => codes.includes(i.code) && i.option === option);
  const textIssue = find(['text_missing', 'text_too_long']);
  const explanationIssue = find(['explanation_too_long']);
  const correctIssue = find(['correct_missing', 'correct_invalid']);
  const { min, max } = types[q.type];
  const choice = q.type === 'multiple_choice';
  const big = length(q.text) <= 90;

  const add = () => {
    onChange({ ...q, options: [...q.options, ''] });
    setTimeout(() => document.getElementById(`q-option-${q.options.length + 1}`)?.focus());
  };

  const input = (i: number, option: string, issue: ReturnType<typeof find>) => (
    <div className="min-w-0 flex-1">
      <textarea
        id={`q-option-${i + 1}`}
        name={`q-option-${i + 1}`}
        rows={1}
        autoComplete="off"
        placeholder={`Isi pilihan ${letter(i)}…`}
        value={option}
        onChange={(e) => onChange({ ...q, options: q.options.map((o, j) => (j === i ? e.target.value : o)) })}
        aria-label={`Isi pilihan ${letter(i)}`}
        aria-invalid={issue ? true : undefined}
        aria-describedby={issue && `q-option-${i + 1}-note`}
        className={cn(field, 'py-3.5 text-xl font-medium')}
      />
      <Counter text={option} limit={limits.option} />
      {issue && (
        <div className="pb-3">
          <Note id={`q-option-${i + 1}-note`} blocked={!isDraft(issue)}>
            {explain(issue, q)}
          </Note>
        </div>
      )}
    </div>
  );
  const bin = (i: number) =>
    choice &&
    q.options.length > min && (
      <HostButton aria-label={`Hapus pilihan ${letter(i)}`} onClick={() => onRemoveOption(i)} className="size-11 shrink-0 px-0! text-mute">
        <Trash2 aria-hidden className="size-5" />
      </HostButton>
    );
  const right = (
    <span className="flex items-center gap-1.5 font-semibold text-good">
      <Check aria-hidden strokeWidth={3} className="size-5" /> Jawaban benar
    </span>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id="q-title" tabIndex={-1} className="text-lg font-semibold tabular-nums">
          {`Soal ${index + 1} dari ${total}`}
        </h2>
        <div className="-mx-3 flex">
          <HostButton aria-label="Geser soal ini ke atas" aria-disabled={index === 0} onClick={() => index > 0 && onMove(index - 1)} className="px-3!">
            <ArrowUp aria-hidden className="size-5" /> Naik
          </HostButton>
          <HostButton aria-label="Geser soal ini ke bawah" aria-disabled={index === total - 1} onClick={() => index < total - 1 && onMove(index + 1)} className="px-3!">
            <ArrowDown aria-hidden className="size-5" /> Turun
          </HostButton>
          <HostButton aria-label="Hapus soal ini" onClick={onDelete} className="px-3! text-bad">
            <Trash2 aria-hidden className="size-5" /> Hapus
          </HostButton>
        </div>
      </div>

      <fieldset className="mt-3">
        <legend className="sr-only">Jenis soal</legend>
        <div className="inline-flex max-w-full rounded-xl bg-bar p-1">
          {(['multiple_choice', 'true_false'] as const).map((type) => (
            <label key={type} className={kind}>
              <input type="radio" name="q-type" checked={q.type === type} onChange={() => onType(type)} className="sr-only" />
              {type === 'multiple_choice' ? 'Pilihan ganda' : 'Benar atau salah'}
            </label>
          ))}
        </div>
      </fieldset>

      <textarea
        id="q-text"
        name="q-text"
        rows={1}
        autoComplete="off"
        aria-label="Pertanyaan"
        placeholder="Tulis pertanyaannya…"
        value={q.text}
        onChange={(e) => onChange({ ...q, text: e.target.value })}
        aria-invalid={textIssue ? true : undefined}
        aria-describedby={textIssue && 'q-text-note'}
        className={cn(field, 'mt-6 leading-tight font-extrabold', big ? 'text-2xl md:text-3xl' : 'text-xl md:text-2xl')}
      />
      <Counter text={q.text} limit={limits.text} />
      {textIssue && (
        <div className="mt-2">
          <Note id="q-text-note" blocked={!isDraft(textIssue)}>
            {explain(textIssue, q)}
          </Note>
        </div>
      )}

      <fieldset id="q-options" tabIndex={-1} className="mt-6" aria-describedby={correctIssue && 'q-correct-note'}>
        <legend className="sr-only">Pilihan jawaban</legend>
        <div role="alert" id="q-correct-note">
          {(correctIssue || lostCorrect) && (
            <Note blocked={correctIssue && !isDraft(correctIssue)}>
              {lostCorrect ? 'Jawaban yang tadi benar sudah dihapus. Tandai jawaban benar yang baru.' : explain(correctIssue!, q)}
            </Note>
          )}
        </div>
        <ul className="mt-3 space-y-2.5">
          {q.options.map((option, i) => {
            const issue = find(['option_empty', 'option_too_long'], i + 1);
            const good = q.correct === i + 1;
            return (
              <li key={i} className={cn('rounded-xl bg-tile px-3', good && 'ring-4 ring-good')}>
                <div className="flex items-start gap-3">
                  <label className="flex min-h-14 cursor-pointer items-center gap-2.5 text-xl">
                    <input
                      type="radio"
                      id={`q-correct-${i + 1}`}
                      name="q-correct"
                      checked={good}
                      onChange={() => onChange({ ...q, correct: i + 1 })}
                      aria-label={`Pilihan ${letter(i)} jawaban yang benar`}
                      className="size-6 shrink-0 accent-good"
                    />
                    <Letter option={i} />
                  </label>
                  {input(i, option, issue)}
                  <div className="flex min-h-14 items-center">
                    {good && <span className="max-lg:hidden">{right}</span>}
                    {bin(i)}
                  </div>
                </div>
                {good && <p className="pb-3 pl-[4.875rem] lg:hidden">{right}</p>}
              </li>
            );
          })}
        </ul>
        {choice &&
          (q.options.length < max ? (
            <HostButton onClick={add} className="mt-3 -ml-3 px-3! text-accent">
              <Plus aria-hidden className="size-5" /> Tambah pilihan
            </HostButton>
          ) : (
            <p className="mt-4 text-mute">{`Sudah ${max} pilihan, paling banyak untuk satu soal.`}</p>
          ))}
      </fieldset>

      <label htmlFor="q-explanation" className="mt-8 block font-semibold">
        Penjelasan <span className="font-normal text-mute">(boleh kosong, tampil setelah jawaban dibuka)</span>
      </label>
      <textarea
        id="q-explanation"
        name="q-explanation"
        rows={2}
        autoComplete="off"
        placeholder="Kenapa jawaban itu benar…"
        value={q.explanation}
        onChange={(e) => onChange({ ...q, explanation: e.target.value })}
        aria-invalid={explanationIssue ? true : undefined}
        aria-describedby={explanationIssue && 'q-explanation-note'}
        className={cn(field, 'mt-2 max-h-96 bg-tile p-4 text-lg')}
      />
      <Counter text={q.explanation} limit={limits.explanation} />
      {explanationIssue && (
        <div className="mt-2">
          <Note id="q-explanation-note" blocked>
            {explain(explanationIssue, q)}
          </Note>
        </div>
      )}
      {q.settings && <p className="mt-6 text-pretty text-mute">Soal ini punya aturan sendiri, misalnya batas waktu. Aturan itu tidak berubah.</p>}
    </div>
  );
}
