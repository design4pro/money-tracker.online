import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

/** Reads `--mt-<name>: light-dark(#light, #dark);` (or a single hex shared by both modes). */
function token(name: string, mode: 'light' | 'dark'): string {
  const pair = css.match(new RegExp(`--mt-${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`, 'i'));
  if (pair) return pair[mode === 'light' ? 1 : 2]!;
  const single = css.match(new RegExp(`--mt-${name}:\\s*(#[0-9a-f]{6});`, 'i'));
  if (!single) throw new Error(`token --mt-${name} not found`);
  return single[1]!;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const modes = ['light', 'dark'] as const;

describe('design token contrast (WCAG 2.2)', () => {
  it.each(modes)('form control borders reach 3:1 on every surface (%s)', (mode) => {
    for (const surface of ['canvas', 'base', 'recessed']) {
      expect(contrast(token('border-control', mode), token(surface, mode))).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(modes)('text and status colours reach 4.5:1 on the canvas (%s)', (mode) => {
    for (const name of ['text', 'text-subtle', 'accent-text', 'link', 'success', 'warning', 'danger']) {
      expect(contrast(token(name, mode), token('canvas', mode)), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(modes)('text on the accent fill reaches 4.5:1 (%s)', (mode) => {
    expect(contrast(token('accent-fg', mode), token('accent', mode))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(modes)('focus ring and chart series reach 3:1 on the canvas (%s)', (mode) => {
    const names = ['focus-ring', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `chart-${n}`), 'chart-other'];
    for (const name of names) {
      expect(contrast(token(name, mode), token('canvas', mode)), name).toBeGreaterThanOrEqual(3);
    }
  });

  it('maps the shadcn input border to the control token, not the decorative line', () => {
    expect(css).toMatch(/--input:\s*var\(--mt-border-control\)/);
    expect(css).toMatch(/--border:\s*var\(--mt-line\)/);
  });
});
