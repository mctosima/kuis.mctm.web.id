import { Fragment, memo, type ReactNode, useLayoutEffect, useMemo, useRef } from 'react';
import { cn } from '../shared';
import { language } from './languages.ts';
import { highlighter, math, useLazy } from './load.ts';
import { hasMath, type Part, parse, width } from './parse.ts';

/** A text of a teacher, with its formulas and code. compact: in a list, where everything stays on the line. Only phrasing elements, so it fits in a heading or a button. */
export const RichText = memo(function RichText({ text, compact }: { text: string; compact?: boolean }) {
  const parts = useMemo(() => parse(text), [text]);
  const loaded = useLazy(hasMath(parts) ? math : null);
  return parts.map((part, i) => {
    if (part.kind === 'text') {
      const glued = isShort(parts[i - 1]) ? closing(part.text) : '';
      return <Fragment key={i}>{part.text.slice(glued.length)}</Fragment>;
    }
    if (part.kind === 'code') return part.block && !compact ? <CodeBlock key={i} code={part.code} lang={part.lang} /> : <InlineCode key={i} code={part.code} />;
    const next = parts[i + 1];
    // A fraction is small in a sentence, but an answer that is only a formula has room for a large one.
    const tex = parts.length === 1 && !compact ? `\\displaystyle ${part.tex}` : part.tex;
    const formula = <Formula part={part} html={(compact ? loaded?.renderCompact : loaded?.render)?.(tex, part.display) ?? null} block={part.display && !compact} />;
    // "$x$?" must not leave the question mark alone on the next line.
    const tail = isShort(part) && next?.kind === 'text' ? closing(next.text) : '';
    return tail ? (
      <span key={i} className="whitespace-nowrap">
        {formula}
        {tail}
      </span>
    ) : (
      <Fragment key={i}>{formula}</Fragment>
    );
  });
});

type MathPart = Extract<Part, { kind: 'math' }>;
const isShort = (part: Part | undefined) => part?.kind === 'math' && !part.display && part.source.length <= 24 && width([part]) <= 8;
/** Only a few: what stays on one line with the formula must fit on a phone. */
const closing = (text: string) => /^[.,;:!?)\]”"'%]{1,3}/.exec(text)?.[0] ?? '';

function Formula({ part, html, block }: { part: MathPart; html: string | null; block: boolean }) {
  if (html === null) return <span className={cn('break-words', block && 'my-[0.4em] block')}>{part.source}</span>;
  return (
    <Fit block={block} content={html} className={block ? 'rich-math my-[0.4em]' : 'rich-math'}>
      {/* KaTeX's own HTML, made with trust off: math.ts. */}
      <span className={block ? 'block w-max' : undefined} dangerouslySetInnerHTML={{ __html: html }} />
    </Fit>
  );
}

const InlineCode = ({ code }: { code: string }) => (
  <code className="rounded-[0.3em] bg-ink/8 box-decoration-clone px-[0.3em] py-[0.1em] font-mono text-[0.9em] font-medium break-words whitespace-pre-wrap">{code}</code>
);

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const known = language(lang);
  const highlight = useLazy(useMemo(() => known && highlighter(known), [known]));
  const lines = useMemo(() => {
    try {
      return highlight?.(code);
    } catch {
      return null; // plain code is still code
    }
  }, [highlight, code]);
  const content: ReactNode = lines
    ? lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && '\n'}
          {line.map((token, j) => (
            <span key={j} style={{ color: token.color }}>
              {token.text}
            </span>
          ))}
        </Fragment>
      ))
    : code;
  return (
    <Fit block smallest={0.85} content={code} className="my-[0.5em] rounded-[0.5em] bg-ink/6 px-[0.8em] py-[0.6em] text-left font-mono text-[max(0.75em,0.9rem)] leading-normal font-normal">
      <code className="block w-max whitespace-pre">{content}</code>
    </Fit>
  );
}

/** Never wider than its place: first a little smaller, down to where it is still easy to read, then it scrolls sideways within its own box. */
function Fit({ block, smallest = 0.75, content, className, children }: { block: boolean; smallest?: number; content: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!;
    let around = box.parentElement!;
    while (/^(inline|contents)$/.test(getComputedStyle(around).display)) around = around.parentElement!;
    const mark = () => {
      const rest = box.scrollWidth - box.clientWidth - box.scrollLeft;
      box.toggleAttribute('data-more', box.hasAttribute('data-wide') && rest > 2);
    };
    const fit = () => {
      box.removeAttribute('data-wide');
      box.removeAttribute('tabindex');
      box.style.fontSize = '';
      const room = inner(block ? box : around);
      // A formula in a sentence continues on the next line after a sign such as =, so only its widest piece counts.
      const pieces = block ? [box.firstElementChild as HTMLElement] : [...box.querySelectorAll<HTMLElement>('.katex-html > .katex-base')];
      // Not getBoundingClientRect, which includes the scale of the phone preview.
      const needed = Math.max(...pieces.map((piece) => piece.offsetWidth), 0);
      if (needed > room + 1) {
        const size = Math.max(smallest, (room / needed) * 0.99);
        box.style.fontSize = `${parseFloat(getComputedStyle(box).fontSize) * size}px`;
        if (needed * size > room + 1) {
          box.setAttribute('data-wide', '');
          // The arrow keys can scroll it too. In a button, the button keeps the focus.
          if (!box.closest('button')) box.tabIndex = 0;
        }
      }
      mark();
    };
    fit();
    // The projector's text also grows with the height of the window. What fit() itself changes is not in here, so it never starts itself again.
    const place = () => [around.clientWidth, ...[box.parentElement!, document.documentElement].map((e) => getComputedStyle(e).fontSize)].join();
    let last = place();
    const refit = () => {
      if (place() === last) return;
      fit();
      last = place();
    };
    const watch = new ResizeObserver(refit);
    watch.observe(around);
    // A place that holds only a formula keeps its size when the text size around it changes.
    window.addEventListener('resize', refit);
    // A font that is used for the first time can still change the width.
    document.fonts.addEventListener('loadingdone', fit);
    box.addEventListener('scroll', mark, { passive: true });
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', refit);
      document.fonts.removeEventListener('loadingdone', fit);
      box.removeEventListener('scroll', mark);
    };
  }, [block, smallest, content]);
  return (
    <span ref={ref} className={cn('rich-fit', block && 'block', className)}>
      {children}
    </span>
  );
}

function inner(box: HTMLElement) {
  const style = getComputedStyle(box);
  return box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
}
