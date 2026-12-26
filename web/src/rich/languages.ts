/** The languages that get colors, with the other names people use for them. */
const NAMES = {
  bash: 'sh shell shellscript zsh', c: '', cpp: 'c++ cc', csharp: 'c# cs', css: '', dart: '', go: 'golang', html: 'htm', java: '', javascript: 'js jsx node',
  json: '', kotlin: 'kt', matlab: 'octave', pascal: 'delphi', php: '', python: 'py python3', r: '', rust: 'rs', sql: 'mysql postgresql postgres sqlite',
  swift: '', typescript: 'ts',
};
export type Language = keyof typeof NAMES;
export const languages = Object.keys(NAMES) as Language[];

/** Names without colors. They are not in the code either, unlike any other word behind the opening backticks. */
const PLAIN = new Set(
  `text txt plain plaintext pseudocode pseudo-code pseudo pseudokode console
  apl asm asp.net assembly clojure cobol dockerfile elixir erlang f# fortran fsharp graphql groovy haskell jsonc julia latex lisp lua makefile markdown md
  objective-c objectivec ocaml perl powershell prolog ps1 rb ruby sass scala scss solidity svelte svg tex toml tsx vb vba vb.net vbnet verilog vhdl vue xml yaml yml zig`.split(/\s+/),
);

export const isLanguage = (name: string) => PLAIN.has(name) || language(name) !== null;

export const language = (name: string): Language | null => (name && languages.find((key) => key === name || NAMES[key].split(' ').includes(name))) || null;
