// Commands of LaTeX that lose their backslash in JSON when it was not doubled: "\theta" becomes a tab and "heta".

/** Those that start with \n, \r, or \t, without that letter. \b and \f need no list: no text means the characters that they become. */
const AFTER: Record<string, Set<string>> = Object.fromEntries(
  Object.entries({
    n: `abla atural cong e earrow eg egmedspace egthickspace egthinspace eq eqq ewline exists geq geqq geqslant gtr i leftarrow leftrightarrow leq leqq leqslant less mid
      obreak obreakspace olimits onumber ormalsize ot otag otin otni parallel prec preceq rightarrow shortmid shortparallel sim subseteq subseteqq succ succeq supseteq supseteqq
      triangleleft trianglelefteq triangleright trianglerighteq u vDash vdash warrow Leftarrow Leftrightarrow Rightarrow VDash Vdash`,
    r: 'Vert aisebox angle brace brack ceil floor group ho ight ightarrow ightarrowtail ightharpoondown ightharpoonup ightleftarrows ightleftharpoons ightrightarrows ightsquigarrow ightthreetimes m moustache times ule vert',
    t: `ag an anh au binom ext extasciicircum extasciitilde extbackslash extbar extbf extcircled extcolor extdegree extdollar extgreater extit extless extmd extnormal extrm extsf extstyle exttt extunderscore extup
      frac h herefore heta hetasym hickapprox hicksim hickspace hinspace ilde imes iny o op riangle riangledown riangleleft rianglelefteq riangleq riangleright rianglerighteq t woheadleftarrow woheadrightarrow`,
  }).map(([letter, words]) => [letter, new Set(words.split(/\s+/))]),
);

/** Whether `\` and this letter, with these letters behind it, are the start of a command. rest: the text after the letter. */
export function isCommand(letter: string, rest: string): boolean {
  const word = /^[a-zA-Z]+/.exec(rest)?.[0] ?? '';
  if (letter === 'b' || letter === 'f') return word !== '';
  if (letter === 'n' && word === 'i' && /^i[ \t]?[.)]/.test(rest)) return false; // a new line and "i." of a list
  return AFTER[letter]?.has(word) ?? false;
}
