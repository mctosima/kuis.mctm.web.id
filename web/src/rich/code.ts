// The colors of code. Loaded only for a code block in one of these languages, and each language is a file of its own.
import { createCssVariablesTheme, createHighlighterCore, type LanguageInput } from '@shikijs/core';
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript';
import type { Language } from './languages.ts';

export interface Token {
  text: string;
  /** A CSS variable from index.css, so light and dark mode need no second pass. */
  color?: string;
}
/** The code as lines of tokens. */
export type Highlight = (code: string) => Token[][];

const grammars: Record<Language, LanguageInput> = {
  bash: () => import('@shikijs/langs/bash'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  css: () => import('@shikijs/langs/css'),
  dart: () => import('@shikijs/langs/dart'),
  go: () => import('@shikijs/langs/go'),
  html: () => import('@shikijs/langs/html'),
  java: () => import('@shikijs/langs/java'),
  javascript: () => import('@shikijs/langs/javascript'),
  json: () => import('@shikijs/langs/json'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  matlab: () => import('@shikijs/langs/matlab'),
  pascal: () => import('@shikijs/langs/pascal'),
  php: () => import('@shikijs/langs/php'),
  python: () => import('@shikijs/langs/python'),
  r: () => import('@shikijs/langs/r'),
  rust: () => import('@shikijs/langs/rust'),
  sql: () => import('@shikijs/langs/sql'),
  swift: () => import('@shikijs/langs/swift'),
  typescript: () => import('@shikijs/langs/typescript'),
};

const theme = 'khuizzz';
// Regular expressions of the browser itself: the usual engine is WebAssembly, which our security policy blocks.
const highlighter = createHighlighterCore({
  themes: [createCssVariablesTheme({ name: theme, variablePrefix: '--code-', fontStyle: false })],
  langs: [],
  engine: createJavaScriptRegexEngine({ forgiving: true }),
});

export async function load(lang: Language): Promise<Highlight> {
  const shiki = await highlighter;
  await shiki.loadLanguage(grammars[lang]);
  return (code) => shiki.codeToTokensBase(code, { lang, theme }).map((line) => line.map(({ content, color }) => ({ text: content, color })));
}
