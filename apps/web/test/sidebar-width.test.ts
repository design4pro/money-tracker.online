import { describe, expect, it } from 'vitest';
import {
  clampWidth,
  presetFor,
  SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_PRESETS,
  sidebarWidthCss,
  viewportMaxWidth,
} from '~/lib/sidebar-width';

describe('sidebar width', () => {
  it('has a 256-420px range, a 320px default and 16px steps', () => {
    expect(SIDEBAR_WIDTH).toEqual({ min: 256, max: 420, default: 320, step: 16 });
  });

  it.each([
    [255, 256],
    [421, 420],
    [300.6, 301],
    [320, 320],
  ])('clamps %j to %j', (px, expected) => {
    expect(clampWidth(px)).toBe(expected);
  });

  it('lets a lower maximum win, even below the minimum', () => {
    expect(clampWidth(300, 200)).toBe(200);
    expect(clampWidth(400, 320)).toBe(320);
  });

  it.each([
    [600, 256],
    [768, 320],
    [800, 352],
    [868, 420],
    [1280, 420],
  ])('keeps the page panel at least 440px wide in a %jpx window: at most %jpx', (innerWidth, max) => {
    expect(viewportMaxWidth(innerWidth)).toBe(max);
  });

  it('writes the viewport limit into the CSS value, for server HTML', () => {
    expect(sidebarWidthCss(320)).toBe('min(320px, max(256px, 100vw - 448px))');
  });

  it('offers Narrow, Default and Wide inside the range', () => {
    expect(SIDEBAR_WIDTH_PRESETS.map((preset) => [preset.label, preset.width])).toEqual([
      ['Narrow', 256],
      ['Default', 320],
      ['Wide', 400],
    ]);
    for (const preset of SIDEBAR_WIDTH_PRESETS) {
      expect(preset.width).toBeGreaterThanOrEqual(SIDEBAR_WIDTH.min);
      expect(preset.width).toBeLessThanOrEqual(SIDEBAR_WIDTH.max);
    }
  });

  it('names the preset a width matches, or none', () => {
    expect(presetFor(320)).toBe('320');
    expect(presetFor(333)).toBe('');
  });
});
