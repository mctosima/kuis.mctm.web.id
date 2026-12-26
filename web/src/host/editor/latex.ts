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

/** The common ones with another first letter, and those with \b and \f. Not all: a missing one only matters in a text where some backslashes were doubled and others not. */
const OTHERS = new Set(
  `acute aleph align aligned alpha amalg angle approx approxeq arccos arcsin arctan arg array arrow ast asymp bar barwedge because begin beta beth bf bigcap bigcirc bigcup bigg Bigg biggl
  biggr bigl Bigl bigodot bigoplus bigotimes bigr Bigr bigstar bigtriangledown bigtriangleup bigvee bigwedge big Big binom blacksquare bmod boldsymbol bold bot bowtie Box boxed breve bullet
  cancel cap cdot cdots ce centerdot cfrac check chi choose circ circledast clubsuit colon color complement coprod cos cosh cot coth csc cup curlyvee curlywedge dagger dashv dbinom ddagger ddot ddots
  deg delta Delta det dfrac diamond diamondsuit dim displaystyle div dot doteq dots dotsb dotsc downarrow Downarrow ell emptyset end enspace epsilon equiv eta exp fbox flat footnotesize forall frac frown
  gamma Gamma gcd ge geq geqslant gets gg ggg grave gt hat hbar hbox heartsuit hline hom hookleftarrow hookrightarrow hphantom hspace iff iiint iint Im imath implies impliedby in inf infty int intercal iota it
  jmath kappa ker kern lambda Lambda land langle large Large lbrace lbrack lceil ldots le left leftarrow Leftarrow leftrightarrow Leftrightarrow leq leqslant lfloor lg lhd lim liminf limits limsup ll lll ln lnot log
  longleftarrow Longleftarrow longleftrightarrow Longleftrightarrow longmapsto longrightarrow Longrightarrow lor lt lVert lvert mapsto mathbb mathbf mathbin mathcal mathfrak mathit mathop mathrel mathring mathrm mathscr mathsf mathtt
  max measuredangle middle mid min mod models mp mu multimap oint odot omega Omega ominus operatorname oplus oslash otimes over overbrace overleftarrow overline overrightarrow overset parallel partial perp phantom phi Phi pi Pi pm
  pmod Pr prec preceq prime prod propto psi Psi qquad quad Re scriptstyle sec setminus sf sharp sigma Sigma sim simeq sin sinh small smallint smallsetminus smile spadesuit sqcap sqcup sqrt sqsubseteq sqsupseteq square stackrel star
  subset subseteq subsetneq succ succeq sum sup supset supseteq supsetneq surd swarrow searrow underbrace underline underset unlhd uparrow Uparrow updownarrow uplus upsilon Upsilon
  varepsilon varkappa varnothing varphi varpi varrho varsigma vartheta vartriangle vdash vDash vdots vec vee vert Vert vphantom vspace wedge widehat widetilde wp wr xi Xi xleftarrow xrightarrow zeta
  argmax argmin backslash bigsqcup boxtimes cal checkmark colorbox coloneqq cong copyright degree dotplus emph gimel gtrsim href hslash huge Huge leadsto lesssim llbracket lozenge mathclap mathstrut
  oiint overbracket pmb smash space Subset substack Theta underbracket url varpropto widecheck xmapsto xRightarrow`.split(/\s+/),
);

/** Whether the letters at the start of this text are a whole command. */
export function isWhole(text: string): boolean {
  const word = /^[a-zA-Z]+/.exec(text)?.[0] ?? '';
  return OTHERS.has(word) || (AFTER[word[0]]?.has(word.slice(1)) ?? false);
}

/** Whether `\` and this letter, with these letters behind it, are the start of a command. rest: the text after the letter. */
export function isCommand(letter: string, rest: string): boolean {
  const word = /^[a-zA-Z]+/.exec(rest)?.[0] ?? '';
  if (letter === 'b' || letter === 'f') return word !== '';
  if (letter === 'n' && word === 'i' && /^i[ \t]?[.)]/.test(rest)) return false; // a new line and "i." of a list
  return AFTER[letter]?.has(word) ?? false;
}
