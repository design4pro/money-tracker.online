/**
 * Light-theme values of the semantic tokens in `design/ui-direction-c-light.md`. Email clients do not support CSS
 * variables or `light-dark()`, so the hex values are repeated here and the message declares itself light-only.
 */
export const color = {
  canvas: '#fffefd',
  base: '#ffffff',
  recessed: '#f6f4f1',
  hairline: '#e6e3de',
  text: '#1d1b18',
  textSubtle: '#6a655d',
  accent: '#e56a07',
  accentFg: '#1d0f03',
  link: '#2a5fe0',
} as const;

/** Web fonts do not load reliably in mail, so the design fonts (Inter, JetBrains Mono) fall back to system ones. */
export const font = {
  sans: "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
} as const;
