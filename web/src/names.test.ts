import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Names that a Mac or Windows disk, or an import without its extension, can mix up: Settings.tsx and settings.ts. */
function clashes(paths: string[]): string[][] {
  const same = new Map<string, string[]>();
  for (const path of paths) {
    const key = path.toLowerCase().replace(/\.tsx?$/, '');
    same.set(key, [...(same.get(key) ?? []), path]);
  }
  return [...same.values()].filter((group) => group.length > 1);
}

test('no two files have names that some computers mix up', () => {
  const paths = readdirSync(import.meta.dirname, { recursive: true, withFileTypes: true })
    .map((entry) => join(entry.parentPath, entry.name) + (entry.isDirectory() ? '/' : ''));
  assert.ok(paths.length > 20);
  assert.deepEqual(clashes(paths), []);
});

test('the check finds such names', () => {
  assert.deepEqual(clashes(['a/Settings.tsx', 'a/settings.ts', 'a/settings.test.ts', 'a/settings/', 'b/settings.ts']), [['a/Settings.tsx', 'a/settings.ts']]);
  assert.deepEqual(clashes(['Logo.svg', 'logo.svg']), [['Logo.svg', 'logo.svg']]);
  assert.deepEqual(clashes(['a/', 'A/']), [['a/', 'A/']]);
});
