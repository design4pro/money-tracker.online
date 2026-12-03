import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Whole Mask Rule (DESIGN.md, Money): amounts reach the page only through `Money` (and transfer names), so
 * "Hide amounts" can mask every one of them. These checks catch the usual ways an amount would slip past it.
 */

const src = resolve(process.cwd(), 'src');

function files(dir: string, extensions: string[]): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext)))
    .map((entry) => join(entry.parentPath, entry.name));
}

const sources = files(src, ['.ts', '.tsx']).map((file) => ({
  path: relative(src, file).split('\\').join('/'),
  text: readFileSync(file, 'utf8'),
}));

const RULES: { name: string; pattern: RegExp; allowed: (path: string) => boolean }[] = [
  {
    name: '`formatMoney(` outside `Money`',
    pattern: /\bformatMoney\(/,
    allowed: (path) => ['lib/format.ts', 'components/money.tsx', 'lib/transfers.ts'].includes(path),
  },
  {
    name: '`.toLocaleString(` outside shadcn sources',
    pattern: /\.toLocaleString\(/,
    allowed: (path) => path.startsWith('components/ui/'),
  },
  {
    name: '`<ChartTooltipContent` without `formatter=` as its first prop',
    pattern: /<ChartTooltipContent(?!\s+formatter=)/,
    allowed: () => false,
  },
  {
    name: '`AmountsShown` outside the splits editor',
    pattern: /\bAmountsShown\b/,
    allowed: (path) => ['components/hide-amounts.tsx', 'components/splits-editor.tsx'].includes(path),
  },
];

describe('amount output', () => {
  it('finds the source files', () => {
    expect(sources.length).toBeGreaterThan(20);
    expect(sources.some((file) => file.path === 'components/money.tsx')).toBe(true);
  });

  for (const rule of RULES) {
    it(`has no ${rule.name}`, () => {
      // The whole file is searched, so a prop on the next line still counts; each hit is reported with its line.
      const pattern = new RegExp(rule.pattern.source, 'g');
      const found = sources
        .filter((file) => !rule.allowed(file.path))
        .flatMap((file) =>
          Array.from(
            file.text.matchAll(pattern),
            (match) => `${file.path}:${file.text.slice(0, match.index).split('\n').length}`,
          ),
        );
      expect(found).toEqual([]);
    });
  }
});
