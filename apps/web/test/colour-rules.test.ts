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
  '(?:bg|text|border(?:-[xytrblse])?|ring-offset|inset-ring|ring|outline|fill|stroke|from|via|to|inset-shadow|drop-shadow|shadow|accent|caret|decoration|divide|placeholder)';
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
    // Variants between `dark:` and the utility may hold `/`, `.` or `@`, as in `dark:group-hover/card:bg-muted`.
    pattern: new RegExp(`\\bdark:(?:[\\w\\-\\[\\]=&>*()/.@]+:)*${UTILITY}-`),
    applies: () => true,
  },
  {
    name: 'colour function',
    // `bg-[oklch(…)]`, `style={{ color: 'rgb(…)' }}` and the like; `color-mix(in oklab, …)` of tokens stays allowed.
    // A name after `.` or inside an identifier is a method or function of our own, as in `config.color(` or `hexColor(`.
    pattern: /(?<![.\w$])(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\(/,
    applies: () => true,
  },
  { name: 'legacy token', pattern: /--mt-|accent-text/, applies: () => true },
  {
    name: 'hex colour',
    // 3, 4, 6 and 8 digits: #rgb, #rgba, #rrggbb, #rrggbbaa. Not after `&` (`&#160;` entities) or a word character,
    // and not in a link target (`href="#add"`, `to="/goals#add"`). Digits alone count only in a colour position,
    // after a quote, `[`, `:`, `=` or `,` (`fill="#000"`, `bg-[#000]`), so issue numbers such as `#123` pass.
    pattern:
      /(?<![&\w]|(?:href|to)=["'][^"']*)#(?:(?=\w*[a-fA-F])|(?<=["'[:=,]\s*#))(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/,
    // shadcn's chart reads Recharts' own attribute colours; the two forms hold a user-chosen default colour.
    applies: (file) =>
      !['apps/web/src/components/ui/chart.tsx', 'category-form.tsx', 'tags-panel.tsx'].some((allowed) =>
        file.endsWith(allowed),
      ),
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

  it('catches palette, dark:, colour function, legacy and hex colours', () => {
    const [palette, dark, colourFunction, legacy, hex] = RULES;
    expect(palette!.pattern.test('bg-black/50')).toBe(true);
    expect(palette!.pattern.test('text-red-600')).toBe(true);
    expect(palette!.pattern.test('ring-offset-white')).toBe(true);
    expect(palette!.pattern.test('border-t-slate-200')).toBe(true);
    expect(palette!.pattern.test('bg-background')).toBe(false);
    expect(palette!.pattern.test('ring-offset-background')).toBe(false);
    expect(dark!.pattern.test('dark:aria-invalid:ring-destructive/40')).toBe(true);
    expect(dark!.pattern.test('dark:group-hover/card:bg-muted')).toBe(true);
    expect(dark!.pattern.test('dark:hidden')).toBe(false);
    expect(colourFunction!.pattern.test('bg-[oklch(70%_0.1_200)]')).toBe(true);
    expect(colourFunction!.pattern.test("style={{ color: 'rgb(0 0 0)' }}")).toBe(true);
    expect(colourFunction!.pattern.test('text-[hsl(0_0%_40%)]')).toBe(true);
    expect(colourFunction!.pattern.test('bg-[color-mix(in_oklab,var(--fill)_50%,transparent)]')).toBe(false);
    expect(colourFunction!.pattern.test('const tone = config.color(key);')).toBe(false);
    expect(colourFunction!.pattern.test('const tone = hexColor(key);')).toBe(false);
    expect(colourFunction!.pattern.test('fill: color(display-p3 1 0 0)')).toBe(true);
    expect(legacy!.pattern.test('var(--mt-base)')).toBe(true);
    expect(hex!.pattern.test('fill="#ccc"')).toBe(true);
    expect(hex!.pattern.test('bg-[#f6821f]')).toBe(true);
    expect(hex!.pattern.test('#ffff')).toBe(true);
    expect(hex!.pattern.test('#f6821f80')).toBe(true);
    expect(hex!.pattern.test('fill="#000"')).toBe(true);
    expect(hex!.pattern.test('bg-[#000]')).toBe(true);
    expect(hex!.pattern.test('stroke: #333;')).toBe(true);
    expect(hex!.pattern.test('href="#main"')).toBe(false);
    expect(hex!.pattern.test('href="#add"')).toBe(false);
    expect(hex!.pattern.test("<Link to='/goals#face'>")).toBe(false);
    expect(hex!.pattern.test('&#8722;40.00')).toBe(false);
    expect(hex!.pattern.test('1&#160;000')).toBe(false);
    expect(hex!.pattern.test('Fixes #123')).toBe(false);
    expect(hex!.pattern.test('see (#4567)')).toBe(false);
    expect(hex!.pattern.test('stroke="#cafe"')).toBe(true);
  });

  it('checks site files for hex colours too', () => {
    const hex = RULES.find((rule) => rule.name === 'hex colour')!;
    expect(hex.applies(resolve(root, 'apps/site/src/pages/index.astro'))).toBe(true);
    expect(hex.applies(resolve(root, 'apps/web/src/components/ui/chart.tsx'))).toBe(false);
  });
});
