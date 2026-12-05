/**
 * Colour maths for the token tests: parses the CSS colour forms `tokens.css` uses, converts them to sRGB and computes
 * WCAG 2.2 contrast. Only test code uses this; it is plain floating-point maths on colours, never on money.
 */

/** Gamma-encoded sRGB channels from 0 to 1, plus alpha. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export type Mode = 'light' | 'dark';

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

function fromHex(hex: string): Rgba {
  const digits = hex.length === 4 ? [...hex.slice(1)].map((d) => d + d).join('') : hex.slice(1);
  const channel = (i: number) => parseInt(digits.slice(i, i + 2), 16) / 255;
  return { r: channel(0), g: channel(2), b: channel(4), a: 1 };
}

/** OKLCH to gamma-encoded sRGB through the OKLab matrices; out-of-gamut channels are clamped. */
export function fromOklch(l: number, c: number, h: number, a = 1): Rgba {
  const hue = (h * Math.PI) / 180;
  const A = c * Math.cos(hue);
  const B = c * Math.sin(hue);
  const l1 = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m1 = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s1 = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const r = 4.0767416621 * l1 - 3.3077115913 * m1 + 0.2309699292 * s1;
  const g = -1.2684380046 * l1 + 2.6097574011 * m1 - 0.3413193965 * s1;
  const b = -0.0041960863 * l1 - 0.7034186147 * m1 + 1.707614701 * s1;
  return { r: encode(clamp(r)), g: encode(clamp(g)), b: encode(clamp(b)), a };
}

interface Oklch {
  l: number;
  c: number;
  h: number;
  a: number;
}

function parseOklch(value: string): Oklch | null {
  const m = value.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/);
  if (!m) return null;
  const alpha = m[5] === undefined ? 1 : Number(m[5]) / (m[6] ? 100 : 1);
  return { l: Number(m[1]) / (m[2] ? 100 : 1), c: Number(m[3]), h: Number(m[4]), a: alpha };
}

/** Hex in OKLCH, so `color-mix(in oklch, …)` can darken a hex colour. */
function hexToOklch(hex: string): Oklch {
  const { r, g, b } = fromHex(hex);
  const [lr, lg, lb] = [decode(r), decode(g), decode(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180) / Math.PI, a: 1 };
}

/** Parses `#rgb`, `#rrggbb`, `oklch(L% C H [/ A])` and `color-mix(in oklch, <colour>, black N%)`. */
export function parseColor(value: string): Rgba {
  const v = value.trim();
  if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(v)) return fromHex(v);
  const ok = parseOklch(v);
  if (ok) return fromOklch(ok.l, ok.c, ok.h, ok.a);
  const mix = v.match(/^color-mix\(\s*in oklch\s*,\s*(.+?)\s*,\s*black\s+([\d.]+)%\s*\)$/);
  if (mix) {
    const inner = mix[1]!;
    const base = inner.startsWith('#') ? hexToOklch(inner) : parseOklch(inner);
    if (!base) throw new Error(`cannot parse colour ${inner}`);
    // Black has no hue, so mixing towards it scales lightness and chroma and keeps the hue.
    const keep = 1 - Number(mix[2]) / 100;
    return fromOklch(base.l * keep, base.c * keep, base.h, base.a);
  }
  throw new Error(`cannot parse colour ${value}`);
}

/** Puts a translucent colour over an opaque background, in gamma space as browsers do. */
export function composite(top: Rgba, under: Rgba): Rgba {
  const mixChannel = (t: number, u: number) => t * top.a + u * (1 - top.a);
  return { r: mixChannel(top.r, under.r), g: mixChannel(top.g, under.g), b: mixChannel(top.b, under.b), a: 1 };
}

export function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * decode(r) + 0.7152 * decode(g) + 0.0722 * decode(b);
}

/** WCAG contrast ratio of two opaque colours. */
export function contrast(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Splits `a, b` at the first comma that is not inside parentheses. */
function splitTopLevel(value: string): [string, string] {
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) return [value.slice(0, i).trim(), value.slice(i + 1).trim()];
  }
  throw new Error(`no top-level comma in ${value}`);
}

/**
 * Reads `--<name>: light-dark(a, b);` (or a single value) from a stylesheet and returns the raw value for `mode`.
 * The first declaration wins.
 */
export function token(css: string, name: string, mode: Mode): string {
  const m = css.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`token --${name} not found`);
  const value = m[1]!.trim();
  if (value.startsWith('light-dark(') && value.endsWith(')')) {
    const [light, dark] = splitTopLevel(value.slice('light-dark('.length, -1));
    return mode === 'light' ? light : dark;
  }
  return value;
}
