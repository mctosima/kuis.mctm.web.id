import katex from 'katex';

/** "%" starts a comment in LaTeX and would hide the rest without a word. Teachers mean percent. */
const percent = (tex: string) => tex.replace(/\\[\s\S]|%/g, (found) => (found === '%' ? '\\%' : found));

const known = new Map<string, string | null>();

/** HTML with MathML for screen readers, or null when this is not valid LaTeX. The text comes from another person, so nothing in it is trusted. */
export function render(tex: string, display: boolean): string | null {
  const key = `${display}${tex}`;
  const before = known.get(key);
  if (before !== undefined) return before;
  let refused = false;
  let html: string | null = null;
  try {
    html = katex.renderToString(percent(tex), {
      displayMode: display,
      output: 'htmlAndMathml',
      throwOnError: true,
      strict: 'ignore',
      // Links, pictures, and HTML attributes. KaTeX would show their name in red; the source says more.
      trust: () => {
        refused = true;
        return false;
      },
      // These draw over what stands beside them, and could make the page wider than the screen.
      macros: { '\\rlap': '#1', '\\llap': '#1', '\\clap': '#1', '\\mathrlap': '#1', '\\mathllap': '#1', '\\mathclap': '#1' },
      maxSize: 10,
      maxExpand: 500,
    });
  } catch {
    // Not only ParseError: whatever goes wrong, the question must stay readable.
  }
  if (refused) html = null;
  if (known.size > 500) known.clear(); // the editor asks again for every letter that is typed
  known.set(key, html);
  return html;
}
