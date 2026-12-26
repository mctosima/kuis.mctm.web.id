import { ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { math, useLazy } from '../../rich/load.ts';
import { brokenMath, hasMath, parse } from '../../rich/parse.ts';
import { RichText } from '../../rich/RichText';
import { cn } from '../../shared';
import { id as words } from '../../strings';
import { Note } from './QuestionForm';

const t = words.editor;

/** Says which formula cannot be shown. The question can still be saved and played. */
export function MathNote({ id, text, className }: { id: string; text: string; className?: string }) {
  const used = useMemo(() => hasMath(parse(text)), [text]);
  const loaded = useLazy(used ? math : null);
  const broken = useMemo(() => (loaded ? brokenMath(text, loaded.render) : []), [text, loaded]);
  if (!broken.length) return null;
  const short = (source: string) => ([...source].length > 60 ? `${[...source].slice(0, 59).join('')}…` : source);
  return (
    <div className={cn('break-words', className)}>
      <Note id={id}>{t.brokenMath([...new Set(broken)].map(short), broken.some(loaded!.definesCommand))}</Note>
    </div>
  );
}

const EXAMPLES: [name: string, source: string][] = [
  [t.rich.inline, 'Luas $\\pi r^2$'],
  [t.rich.display, '$$\\frac{a+b}{2}$$'],
  [t.rich.code, 'Isi `x = 5`'],
  [t.rich.block, '```python\nfor i in range(3):\n    print(i)\n```'],
  [t.rich.dollar, '\\$5'],
];

/** How to write math and code, with what it becomes. Closed until the teacher asks for it, so nothing is loaded for it before. */
export function RichHelp() {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="group mt-2">
      <summary className="-ml-1 inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-lg pr-2 font-medium text-accent hover:underline [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-5 shrink-0 group-open:rotate-90" />
        {t.rich.title}
      </summary>
      {open && (
        <div className="mt-1 rounded-xl bg-tile p-4">
          <p className="text-pretty text-mute">{t.rich.body}</p>
          <dl className="mt-3 divide-y divide-line">
            {EXAMPLES.map(([name, source]) => (
              <div key={name} className="grid grid-cols-1 gap-x-6 gap-y-2 py-3 sm:grid-cols-2">
                <dt className="min-w-0">
                  <span className="font-medium text-pretty">{name}</span>
                  <code className="mt-1 block font-mono text-sm break-words whitespace-pre-wrap">{source}</code>
                </dt>
                <dd className="min-w-0 self-center">
                  <span className="sr-only">{t.rich.shown} </span>
                  <RichText text={source} />
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-1 text-pretty text-mute">{t.rich.dollarNote}</p>
        </div>
      )}
    </details>
  );
}
