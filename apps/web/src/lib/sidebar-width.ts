/**
 * The desktop sidebar's width, in whole CSS pixels. The user drags it between `min` and `max`; the keyboard moves it
 * by `step`. These are UI pixels, not money, so plain numbers are right here.
 */
export const SIDEBAR_WIDTH = { min: 256, max: 420, default: 320, step: 16 } as const;

/** The "Sidebar width" choices in the user menu, the single-pointer alternative to dragging (WCAG 2.5.7). */
export const SIDEBAR_WIDTH_PRESETS = [
  { label: 'Narrow', width: 256 },
  { label: 'Default', width: 320 },
  { label: 'Wide', width: 400 },
] as const;

/** What the sidebar leaves for the page: a 440px panel and its 8px right frame. */
export const VIEWPORT_RESERVE = 448;

/** A whole width within [min, `max`]. When `max` is below the minimum, `max` wins. */
export function clampWidth(px: number, max: number = SIDEBAR_WIDTH.max): number {
  return Math.min(max, Math.max(SIDEBAR_WIDTH.min, Math.round(px)));
}

/** The widest the sidebar may be in a window this wide, so the page panel keeps at least 440px. */
export function viewportMaxWidth(innerWidth: number): number {
  return Math.max(SIDEBAR_WIDTH.min, Math.min(SIDEBAR_WIDTH.max, innerWidth - VIEWPORT_RESERVE));
}

/**
 * The `--sidebar-width` value for a saved width. CSS applies the viewport limit, so server HTML, which knows no window
 * width, is already right on first paint.
 */
export function sidebarWidthCss(px: number): string {
  return `min(${px}px, max(${SIDEBAR_WIDTH.min}px, 100vw - ${VIEWPORT_RESERVE}px))`;
}

/** The preset a width matches, as the radio group's value, or `''` after a custom width. */
export function presetFor(px: number): string {
  const preset = SIDEBAR_WIDTH_PRESETS.find((candidate) => candidate.width === px);
  return preset ? String(preset.width) : '';
}
