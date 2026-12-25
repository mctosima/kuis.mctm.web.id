/** The languages that get colors, with the other names people use for them. Any other name is shown as plain code. */
const NAMES = {
  bash: 'sh shell shellscript zsh', c: '', cpp: 'c++ cc', csharp: 'c# cs', css: '', dart: '', go: 'golang', html: 'htm', java: '', javascript: 'js jsx node',
  json: '', kotlin: 'kt', matlab: 'octave', pascal: 'delphi', php: '', python: 'py python3', r: '', rust: 'rs', sql: 'mysql postgresql postgres sqlite',
  swift: '', typescript: 'ts',
};
export type Language = keyof typeof NAMES;
export const languages = Object.keys(NAMES) as Language[];

export const language = (name: string): Language | null => (name && languages.find((key) => key === name || NAMES[key].split(' ').includes(name))) || null;
