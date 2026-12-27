// The finished games of a teacher, at /host?laporan, and the report of one of them, at /host?laporan=12.
import { Check, ChevronLeft, Download } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { call, offlineText, type Problem } from '../../api';
import { ZoomImage } from '../../player/Picture';
import { RichText } from '../../rich/RichText';
import { cn, Letter } from '../../shared';
import { id, numbered, score } from '../../strings';
import type { QuestionReport, Report, ReportEntry, ReportList } from '../../types';
import { HostButton, listAddress, reportAddress } from '../HostButton';
import { useShownAgain } from '../useShownAgain';
import { fileName, inOrder, toCsv } from './csv.ts';

const t = id.report;

/** Everything is inside Login, which hides or removes it, so nothing here may be put outside this tree. */
export default function Reports({ game }: { game?: string }) {
  return game === undefined ? <List /> : <One game={game} />;
}

const Page = ({ back, children }: { back?: boolean; children: ReactNode }) => (
  <main className="mx-auto max-w-5xl px-4 pt-4 pb-[max(4rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-20">
    <a href={back ? listAddress : reportAddress()} className="inline-flex min-h-11 items-center gap-1 text-lg font-semibold text-accent hover:underline">
      <ChevronLeft aria-hidden className="-ml-1 size-6" />
      {back ? id.quizzes.title : t.list}
    </a>
    {children}
  </main>
);

function Trouble({ problem, onRetry }: { problem: Problem; onRetry: () => void }) {
  const { kind } = problem;
  const login = kind === 'login_required' || kind === 'not_host';
  return (
    <div className="mt-6">
      <p role="alert" className="max-w-[50ch] text-xl font-semibold text-pretty">
        {kind === 'not_teacher' ? id.host.notTeacher : (t.problems[kind] ?? offlineText)}
      </p>
      {kind !== 'not_teacher' && kind !== 'report_broken' && (
        <HostButton primary onClick={login ? () => location.reload() : onRetry} className="mt-5 px-6">
          {login ? id.login.again : id.host.retry}
        </HostButton>
      )}
    </div>
  );
}

const Loading = () => (
  <p role="status" className="mt-6 text-lg text-mute">
    {id.loading}
  </p>
);

function List() {
  const [list, setList] = useState<ReportList | null>(null);
  /** What went wrong, and the request that did, to try again. */
  const [failed, setFailed] = useState<{ problem: Problem; retry: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setFailed(null);
    call<ReportList>('/api/reports').then(setList, (problem: Problem) => setFailed({ problem, retry: load }));
  }, []);
  useEffect(load, [load]);
  useShownAgain(load);

  const older = async (shown: ReportEntry[]) => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    await call<ReportList>(`/api/reports?before=${shown.at(-1)!.id}`).then((next) => setList({ ...next, reports: [...shown, ...next.reports] }), (problem: Problem) =>
      setFailed({ problem, retry: () => void older(shown) }),
    );
    setBusy(false);
  };

  return (
    <Page back>
      <h1 className="mt-2 text-4xl font-bold text-balance">{t.list}</h1>
      {list && list.reports.length === 0 && <p className="mt-4 max-w-[55ch] text-lg text-pretty">{list.database ? t.none : t.noDatabase}</p>}
      {list && list.reports.length > 0 && (
        <ul className="mt-6 divide-y divide-line overflow-hidden rounded-3xl bg-tile">
          {list.reports.map((r) => (
            <li key={r.id} className="px-5 py-3 sm:flex sm:items-baseline sm:gap-6 sm:px-6">
              <a href={reportAddress(r.id)} className="inline-flex min-h-11 max-w-full min-w-11 flex-1 items-center text-xl font-semibold text-accent hover:underline">
                <span className="min-w-0 wrap-anywhere">{r.title}</span>
              </a>
              <p className="text-mute tabular-nums">
                {t.when(r.opened_at)}, {t.players(r.players)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {failed && <Trouble problem={failed.problem} onRetry={failed.retry} />}
      {!list && !failed && <Loading />}
      {list?.more && !failed && (
        <HostButton aria-disabled={busy} onClick={() => void older(list.reports)} className="mt-4 text-accent">
          {busy ? t.loadingOlder : t.older}
        </HostButton>
      )}
    </Page>
  );
}

function One({ game }: { game: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  /** Never in the address: a new tab on the projector always opens without names. */
  const [people, setPeople] = useState(false);
  /** The answers that the class never got to see. Not in the address either. */
  const [secrets, setSecrets] = useState(false);
  const load = useCallback(() => {
    setProblem(null);
    call<Report>(`/api/reports/${encodeURIComponent(game)}`).then(setReport, setProblem);
  }, [game]);
  useEffect(load, [load]);

  if (!report) return <Page>{problem ? <Trouble problem={problem} onRetry={load} /> : <Loading />}</Page>;
  const { questions, players, id_label } = report;
  const secret = questions.filter((q) => q.secret).length;
  return (
    <Page>
      <h1 className="mt-2 text-3xl font-bold text-balance wrap-anywhere sm:text-4xl">{report.title}</h1>
      <p className="mt-2 text-lg tabular-nums">
        {t.when(report.opened_at)}, {t.players(players.length)}
      </p>
      {report.incomplete && <p className="mt-4 max-w-[75ch] rounded-2xl bg-tile px-5 py-4 font-semibold text-pretty">{t.incomplete}</p>}
      <p className="mt-3 max-w-[75ch] text-pretty text-mute">{report.changed.length > 0 ? id.settings.summary(report.changed.map(id.settings.is), 0) : t.allDefault}</p>
      {questions.length > 0 && (
        <p className="mt-2 max-w-[75ch] text-pretty text-mute">
          {t.counted(questions.length, report.total)} {report.warmup && t.warmup}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <fieldset className="flex rounded-full bg-bar p-1 max-sm:w-full">
          <legend className="sr-only">{t.view}</legend>
          <View label={t.byQuestion} checked={!people} onChoose={() => setPeople(false)} />
          <View label={t.byPlayer} checked={people} onChoose={() => setPeople(true)} />
        </fieldset>
        <HostButton onClick={() => download(report)} aria-describedby="csv-note" className="text-accent max-sm:-ml-5">
          <Download aria-hidden className="size-5" />
          {t.download}
        </HostButton>
      </div>
      <p id="csv-note" className="mt-3 max-w-[75ch] text-pretty text-mute">
        {t.private(id_label)} {t.downloadNote}
      </p>

      {people ? (
        <Players report={report} />
      ) : questions.length === 0 ? (
        <p className="mt-8 max-w-[55ch] text-lg text-pretty">{t.noQuestions}</p>
      ) : (
        <>
          {secret > 0 && (
            <div className="mt-6">
              <p className="max-w-[75ch] text-pretty">{t.secret(secret, secrets)}</p>
              <HostButton onClick={() => setSecrets(!secrets)} className="-ml-5 text-accent">
                {secrets ? t.hideSecret : t.showSecret}
              </HostButton>
            </div>
          )}
          <ol className="mt-6 divide-y divide-line border-t border-line">
            {questions.map((q) => (
              <Question key={q.number} question={q} hidden={q.secret && !secrets} players={players.length} letters={report.letters} />
            ))}
          </ol>
        </>
      )}
    </Page>
  );
}

/** A radio button, so the browser handles the arrow keys. */
const View = ({ label, checked, onChoose }: { label: string; checked: boolean; onChoose: () => void }) => (
  <label
    className={cn(
      'flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-full px-6 font-semibold whitespace-nowrap',
      'has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent',
      checked ? 'bg-tile text-ink' : 'text-mute hover:text-ink',
    )}
  >
    <input type="radio" name="view" checked={checked} onChange={onChoose} className="sr-only" />
    {label}
  </label>
);

/** hidden leaves out everything that tells which option is correct, also the percentage, because next to the bars that is enough. */
function Question({ question: q, hidden, players, letters }: { question: QuestionReport; hidden: boolean; players: number; letters: boolean }) {
  const correct = hidden ? null : q.correct;
  return (
    <li className="py-7">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-mute">
          {numbered(q.number)}
          {q.multiplier !== 1 && `, ${id.multiplier(q.multiplier).toLowerCase()}`}
        </p>
        <p className="tabular-nums">
          {q.rounds.map((r, i) => (
            <span key={i} className="block sm:text-right">
              {q.rounds.length > 1 && <span className="text-mute">{t.rounds[i]}: </span>}
              {hidden ? (
                <span className="text-mute">{t.answers(r.answered)}</span>
              ) : (
                <>
                  <strong className="text-lg font-semibold">{r.answered > 0 && t.percent(r.percent)}</strong> <span className="text-mute">{t.ofAnswered(r.answered)}</span>
                </>
              )}
            </span>
          ))}
        </p>
      </div>
      {hidden && <p className="text-mute">{t.secretHere}</p>}
      <h2 className="mt-2 max-w-[60ch] text-xl font-semibold wrap-anywhere">
        <RichText text={q.text} />
      </h2>
      {q.image && <ZoomImage src={q.image} lazy className="mt-4 h-52" />}
      <ul className="mt-4 divide-y divide-line overflow-hidden rounded-2xl bg-tile">
        {q.options.map((text, i) => (
          <Row key={i} counts={q.rounds.map((r) => r.counts[i])} players={players} correct={correct === i}>
            {letters && <Letter option={i} />}
            <span className="min-w-0 flex-1 wrap-anywhere">
              <RichText text={text} />
              {correct === i && (
                <span className="mt-0.5 flex items-center gap-1.5 font-semibold text-good">
                  <Check aria-hidden className="size-5" strokeWidth={3} />
                  {id.correct}
                </span>
              )}
            </span>
          </Row>
        ))}
        <Row counts={q.rounds.map((r) => players - r.answered)} players={players}>
          <span className="text-mute">{t.noAnswer}</span>
        </Row>
      </ul>
    </li>
  );
}

/** The same bars as on the projector, but always out of the whole class, so that questions can be compared. */
function Row({ counts, players, correct, children }: { counts: number[]; players: number; correct?: boolean; children: ReactNode }) {
  return (
    <li className="grid items-center gap-x-6 gap-y-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] sm:px-5">
      <div className="flex min-w-0 items-center gap-3 text-lg">{children}</div>
      <div className="space-y-1">
        {counts.map((n, round) => {
          const latest = round === counts.length - 1;
          return (
            <div key={round} className="flex items-center gap-3">
              {counts.length > 1 && <span className="w-24 shrink-0 text-sm text-mute">{t.rounds[round]}</span>}
              <div aria-hidden className="h-3 min-w-0 flex-1 rounded-r bg-ink/8">
                <div className={cn('h-full rounded-r', latest ? (correct ? 'bg-good' : 'bg-mute') : 'bg-mute/45')} style={{ width: `${(100 * n) / Math.max(1, players)}%` }} />
              </div>
              <span className="w-[3ch] shrink-0 text-right font-semibold tabular-nums">
                {n}
                <span className="sr-only"> {t.peopleLabel}</span>
              </span>
            </div>
          );
        })}
      </div>
    </li>
  );
}

function Players({ report }: { report: Report }) {
  const { players, questions, id_label } = report;
  if (players.length === 0) return <p className="mt-8 text-lg">{t.noPlayers}</p>;
  const head = 'py-3 align-bottom font-semibold';
  return (
    <>
      <p className="mt-6 max-w-[75ch] text-pretty">
        {questions.some((q) => q.rounds.length > 1) && t.grade[report.grade_round]} {t.pointsNote}
      </p>
      <table className="mt-4 w-full overflow-hidden rounded-2xl bg-tile text-left">
        <caption className="sr-only">{t.byPlayer}</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cn(head, 'pl-4 sm:pl-5')}>{t.name}</th>
            {id_label && <th scope="col" className={cn(head, 'pl-4 wrap-anywhere max-sm:hidden')}>{id_label}</th>}
            <th scope="col" className={cn(head, 'pl-3 text-right')}>{t.correct}</th>
            <th scope="col" className={cn(head, 'pr-4 pl-3 text-right font-normal text-mute sm:pr-5')}>{t.points}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {inOrder(report).map((p, i) => (
            <tr key={i} className="align-baseline">
              <th scope="row" className="py-3 pl-4 text-lg font-semibold wrap-anywhere max-sm:w-1/2 sm:pl-5">
                {p.name}
                {/* On a phone the number has no room for its own column. */}
                {id_label && (
                  <span className="block text-base font-normal sm:hidden">
                    <span className="sr-only">{id_label} </span>
                    <StudentId of={p.student_id} />
                  </span>
                )}
              </th>
              {id_label && (
                <td className="py-3 pl-4 text-lg wrap-anywhere max-sm:hidden">
                  <StudentId of={p.student_id} />
                </td>
              )}
              <td className="py-3 pl-3 text-right text-lg font-semibold tabular-nums">
                <span className="whitespace-nowrap">{t.ofTotal(p.correct, questions.length)}</span>
                {p.blank > 0 && <span className="block text-sm font-normal text-mute">{t.blank(p.blank)}</span>}
              </td>
              <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap text-mute tabular-nums sm:pr-5">{score(p.points)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

const StudentId = ({ of }: { of?: string }) => (of ? <span className="tabular-nums">{of}</span> : <span className="text-mute">{t.noId}</span>);

/** Made here from what is on the page, so it needs no second request that could carry the numbers in an address or fail halfway. */
function download(report: Report) {
  const address = URL.createObjectURL(new Blob([toCsv(report)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = address;
  link.download = fileName(report);
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 60_000); // Safari still reads it after the click
}
