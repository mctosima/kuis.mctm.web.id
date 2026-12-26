// Everything for math in one file that is loaded only when a text has a formula. The style is part of it, so there is never a formula without its style.
import css from 'katex/dist/katex.min.css?inline';

export { definesCommand, render, renderCompact } from './math.ts';

const style = document.createElement('style');
style.textContent = css;
document.head.append(style);

/** What most formulas need. The others load when they are used. */
const FONTS = ['1em KaTeX_Main', 'italic 1em KaTeX_Math', '1em KaTeX_Size1', '1em KaTeX_Size2', '1em KaTeX_Size3', '1em KaTeX_Size4'];
/** Without its fonts a formula is still readable, so a slow network is not waited for longer than this. */
const PATIENCE_MS = 4000;

export const fonts = () =>
  Promise.race([Promise.allSettled(FONTS.map((font) => document.fonts.load(font))), new Promise((done) => setTimeout(done, PATIENCE_MS))]);
