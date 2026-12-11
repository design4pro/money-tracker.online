import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { composite, contrast, type Mode, parseColor, type Rgba, token } from './color';

const css = readFileSync(resolve(process.cwd(), 'src/tokens.css'), 'utf8');
const styles = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

const modes = ['light', 'dark'] as const;

/** A token's colour in one mode; translucent tokens are composited over `base`. */
function color(name: string, mode: Mode): Rgba {
  const value = parseColor(token(css, name, mode));
  return value.a < 1 ? composite(value, color('background-color-base', mode)) : value;
}

const surface = (name: string, mode: Mode) => color(name === 'base' ? 'background-color-base' : `color-${name}`, mode);
const text = (name: string, mode: Mode) => color(`text-color-${name}`, mode);

const SURFACES = ['canvas', 'base', 'elevated', 'recessed', 'tint', 'fill'];
const TEXT = ['default', 'subtle', 'placeholder', 'link', 'info', 'success', 'danger', 'warning'];

const CHARTS = [
  ...[1, 2, 3, 4, 5, 6].map((n) => `chart-${n}`),
  'chart-other',
  'chart-income',
  'chart-expense',
  'chart-warning',
  'chart-neutral',
  'chart-disabled',
  'chart-skeleton',
];
/** Chart colours allowed below 3:1 on `base` under the Chart Text Rule (DESIGN.md, Chart). */
const CHART_EXCEPTIONS: Record<Mode, string[]> = {
  light: ['chart-2', 'chart-5', 'chart-other', 'chart-neutral', 'chart-disabled', 'chart-skeleton'],
  dark: ['chart-skeleton'],
};

describe('design token contrast (WCAG 2.2)', () => {
  it.each(modes)('text tokens reach 4.5:1 on every surface (%s)', (mode) => {
    for (const name of TEXT) {
      for (const on of SURFACES) {
        expect(contrast(text(name, mode), surface(on, mode)), `${name} on ${on}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const on of SURFACES.filter((s) => s !== 'fill')) {
      expect(contrast(text('brand', mode), surface(on, mode)), `brand on ${on}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      contrast(text('placeholder', mode), surface('control', mode)),
      'placeholder on control',
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each(modes)('each status text reaches 4.5:1 on its own tint (%s)', (mode) => {
    for (const status of ['info', 'success', 'warning', 'danger']) {
      expect(contrast(text(status, mode), surface(`${status}-tint`, mode)), status).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(modes)('text on brand and destructive fills reaches 4.5:1 (%s)', (mode) => {
    const fg = surface('brand-foreground', mode);
    expect(contrast(fg, surface('brand', mode)), 'on brand').toBeGreaterThanOrEqual(4.5);
    expect(contrast(fg, surface('brand-hover', mode)), 'on brand-hover').toBeGreaterThanOrEqual(4.5);
    expect(contrast(color('destructive-foreground', mode), text('danger', mode))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(modes)('the text on each heatmap step reaches 4.5:1 (%s)', (mode) => {
    for (const step of [1, 2, 3, 4, 5]) {
      expect(
        contrast(text(`on-seq-${step}`, mode), surface(`chart-seq-${step}`, mode)),
        `step ${step}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(modes)('control borders and the focus ring reach 3:1 (%s)', (mode) => {
    for (const on of ['canvas', 'base', 'elevated', 'recessed', 'tint', 'control']) {
      expect(
        contrast(surface('line-control', mode), surface(on, mode)),
        `line-control on ${on}`,
      ).toBeGreaterThanOrEqual(3);
    }
    for (const on of ['canvas', 'base', 'elevated', 'recessed', 'tint']) {
      expect(contrast(surface('focus', mode), surface(on, mode)), `focus on ${on}`).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(modes)('chart colours reach 3:1 on base, except the listed ones, which really do not (%s)', (mode) => {
    const base = surface('base', mode);
    for (const name of CHARTS) {
      const ratio = contrast(surface(name, mode), base);
      if (CHART_EXCEPTIONS[mode].includes(name)) expect(ratio, `${name} is listed`).toBeLessThan(3);
      else expect(ratio, name).toBeGreaterThanOrEqual(3);
    }
  });

  it('the current sidebar pill has a visible edge in dark mode, where its fill is close to a hovered row', () => {
    /** A sidebar token in dark mode, following `var()` to the colour it names. */
    const sidebarColor = (name: string): Rgba => {
      const ref = token(css, name, 'dark').match(/^var\(--(?:color-)?([\w-]+)\)$/);
      if (!ref) throw new Error(`--${name} should name a colour token`);
      return ref[1] === 'background-color-base' ? surface('base', 'dark') : surface(ref[1]!, 'dark');
    };
    const pill = sidebarColor('sidebar-current');
    const edge = sidebarColor('sidebar-current-edge');
    const hover = composite({ ...surface('fill', 'dark'), a: 0.5 }, surface('recessed', 'dark'));
    expect(contrast(edge, pill), 'edge on pill').toBeGreaterThanOrEqual(1.4);
    expect(contrast(edge, hover), 'edge on a hovered row').toBeGreaterThanOrEqual(1.4);
  });

  it('hover on a fill stands out from tint, fill and overlay in dark mode, where all three are the same grey', () => {
    for (const on of ['fill', 'tint', 'overlay']) {
      expect(contrast(surface('fill-hover', 'dark'), surface(on, 'dark')), on).toBeGreaterThan(1.1);
    }
  });
});

describe('token mapping', () => {
  it('maps the shadcn names onto the tokens', () => {
    expect(css).toMatch(/--input:\s*var\(--color-line-control\)/);
    expect(css).toMatch(/--border:\s*var\(--color-line\)/);
    expect(css).toMatch(/--ring:\s*var\(--color-focus\)/);
    expect(css).toMatch(/--primary:\s*var\(--color-brand\)/);
    expect(css).toMatch(/--destructive:\s*var\(--text-color-danger\)/);
  });

  it('never defines --color-base, which would turn text-base into a colour', () => {
    expect(css).not.toMatch(/--color-base:/);
  });

  it('emits every theme colour, because charts build their variable names at runtime', () => {
    expect(css).toMatch(/@theme static\s*\{/);
  });

  it('has no legacy --mt- tokens', () => {
    expect(css).not.toContain('--mt-');
    expect(styles).not.toContain('--mt-');
    expect(styles).toMatch(/@import '\.\/tokens\.css';/);
  });
});
