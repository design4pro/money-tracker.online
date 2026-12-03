import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The No Raw Colour Rule (DESIGN.md, Colors): components use semantic tokens only. */

const root = resolve(process.cwd(), '../..');

function files(dir: string, extensions: string[]): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext)))
    .map((entry) => join(entry.parentPath, entry.name));
}

const webFiles = files(resolve(root, 'apps/web/src'), ['.tsx']);
const siteFiles = files(resolve(root, 'apps/site/src'), ['.tsx', '.astro']);

const UTILITY =
  '(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow|accent|caret|decoration|divide|placeholder)';
const PALETTE =
  '(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)';

const RULES: { name: string; pattern: RegExp; applies: (file: string) => boolean }[] = [
  {
    name: 'Tailwind palette class',
    pattern: new RegExp(`\\b${UTILITY}-${PALETTE}(?:-\\d{2,3})?\\b`),
    applies: () => true,
  },
  {
    name: '`dark:` colour class',
    pattern: new RegExp(`\\bdark:(?:[\\w\\-\\[\\]=&>*()]+:)*${UTILITY}-`),
    applies: () => true,
  },
  { name: 'legacy token', pattern: /--mt-|accent-text/, applies: () => true },
  {
    name: 'hex colour',
    pattern: /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/,
    // shadcn's chart reads Recharts' own attribute colours; the two forms hold a user-chosen default colour.
    applies: (file) =>
      file.includes('/apps/web/') &&
      !['components/ui/chart.tsx', 'category-form.tsx', 'tags-panel.tsx'].some((allowed) => file.endsWith(allowed)),
  },
];

function violations(list: string[]): string[] {
  const found: string[] = [];
  for (const file of list) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      for (const rule of RULES) {
        const match = rule.applies(file) ? line.match(rule.pattern) : null;
        if (match) found.push(`${relative(root, file)}:${index + 1} ${rule.name} "${match[0]}"`);
      }
    });
  }
  return found;
}

describe('the No Raw Colour Rule', () => {
  it('finds the files it checks', () => {
    expect(webFiles.length).toBeGreaterThan(20);
    expect(siteFiles.length).toBeGreaterThan(3);
  });

  it('web components use semantic colour tokens only', () => {
    expect(violations(webFiles)).toEqual([]);
  });

  it('site components use semantic colour tokens only', () => {
    expect(violations(siteFiles)).toEqual([]);
  });

  it('catches palette, dark:, legacy and hex colours', () => {
    const [palette, dark, legacy, hex] = RULES;
    expect(palette!.pattern.test('bg-black/50')).toBe(true);
    expect(palette!.pattern.test('text-red-600')).toBe(true);
    expect(palette!.pattern.test('bg-background')).toBe(false);
    expect(dark!.pattern.test('dark:aria-invalid:ring-destructive/40')).toBe(true);
    expect(dark!.pattern.test('dark:hidden')).toBe(false);
    expect(legacy!.pattern.test('var(--mt-base)')).toBe(true);
    expect(hex!.pattern.test('fill="#ccc"')).toBe(true);
    expect(hex!.pattern.test('href="#main"')).toBe(false);
  });
});
