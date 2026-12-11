// The browser and platform tables follow MoneyMatter's device name helper (AGPL-3.0, see NOTICE.md).

/** In order of precedence: most browsers also claim to be the ones further down. */
const BROWSERS: [RegExp, string][] = [
  [/edg(e|a|ios)?\//i, 'Edge'],
  [/opr\/|opera/i, 'Opera'],
  [/firefox|fxios/i, 'Firefox'],
  [/chrome|crios/i, 'Chrome'],
  [/safari/i, 'Safari'],
];

/** iPhone and iPad before Mac, and Android before Linux: they name those too. */
const PLATFORMS: [RegExp, string][] = [
  [/iphone|ipod/i, 'iPhone'],
  [/ipad/i, 'iPad'],
  [/android/i, 'Android'],
  [/windows/i, 'Windows'],
  [/mac os|macintosh/i, 'Mac'],
  [/cros/i, 'ChromeOS'],
  [/linux/i, 'Linux'],
];

const find = (table: [RegExp, string][], userAgent: string) => table.find(([re]) => re.test(userAgent))?.[1];

/**
 * "Chrome on Mac", from what a browser calls itself. `fallback` stands in when it names neither a known browser nor a
 * known platform; by default that is "Passkey", for the name a new passkey starts with.
 */
export function deviceName(userAgent: string, fallback = 'Passkey'): string {
  const browser = find(BROWSERS, userAgent);
  const platform = find(PLATFORMS, userAgent);
  return browser && platform ? `${browser} on ${platform}` : (browser ?? platform ?? fallback);
}
