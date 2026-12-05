import { clampWidth, SIDEBAR_WIDTH } from '~/lib/sidebar-width';

import { ACCOUNT_CATEGORIES } from '@mt/shared';

/**
 * What the sidebar remembers per browser, in `mt_sidebar`, which holds pairs such as
 * `open:1,planning:1,hz:1,ha:0,w:320,cash:0` and lasts a year. `open` falls back to shadcn's own `sidebar_state`
 * cookie, which lasts only 7 days. Both are plain cookies so the server renders the same state the browser shows.
 */
export interface SidebarState {
  /** The desktop sidebar is expanded; Ctrl/Cmd+B collapses it to the icon rail. */
  open: boolean;
  /** The expanded desktop sidebar's width in whole pixels, within `SIDEBAR_WIDTH`. */
  width: number;
  planningOpen: boolean;
  /** Account groups the user closed; every other group is open. */
  closedGroups: string[];
  /** "Hide zero balances" in the accounts options menu. */
  hideZero: boolean;
  /** "Hide amounts" in the sidebar footer: every amount shows as "••••". */
  amountsHidden: boolean;
}

export const DEFAULT_SIDEBAR_STATE: SidebarState = {
  open: true,
  width: SIDEBAR_WIDTH.default,
  planningOpen: false,
  closedGroups: [],
  hideZero: false,
  amountsHidden: false,
};

export const SIDEBAR_COOKIE = 'mt_sidebar';
const SHADCN_COOKIE = 'sidebar_state';
const GROUP_KEYS: readonly string[] = [...ACCOUNT_CATEGORIES, 'other'];

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** One cookie's value from a `Cookie` header or `document.cookie`. */
export function readCookie(header: string | null | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/**
 * The state from the `mt_sidebar` value and the `sidebar_state` value. Only known keys count: `w` with one to four
 * digits (clamped to the width limits), the others with `0` or `1`. The last of a repeated key wins; anything else
 * falls back to the default. `open` in `mt_sidebar` wins over `sidebar_state`.
 */
export function parseSidebarCookie(raw: string | undefined, sidebarOpen: string | undefined): SidebarState {
  let open: boolean | undefined;
  let width = DEFAULT_SIDEBAR_STATE.width;
  let planningOpen = DEFAULT_SIDEBAR_STATE.planningOpen;
  let hideZero = DEFAULT_SIDEBAR_STATE.hideZero;
  let amountsHidden = DEFAULT_SIDEBAR_STATE.amountsHidden;
  const closed = new Set<string>();
  for (const pair of decode(raw ?? '').split(',')) {
    const [key, value, extra] = pair.split(':');
    if (extra !== undefined || value === undefined || !key) continue;
    if (key === 'w') {
      if (/^\d{1,4}$/.test(value)) width = clampWidth(Number.parseInt(value, 10));
      continue;
    }
    if (value !== '0' && value !== '1') continue;
    const on = value === '1';
    if (key === 'open') open = on;
    else if (key === 'planning') planningOpen = on;
    else if (key === 'hz') hideZero = on;
    else if (key === 'ha') amountsHidden = on;
    else if (GROUP_KEYS.includes(key)) {
      if (on) closed.delete(key);
      else closed.add(key);
    }
  }
  return {
    open: open ?? (sidebarOpen === 'false' ? false : DEFAULT_SIDEBAR_STATE.open),
    width,
    planningOpen,
    closedGroups: GROUP_KEYS.filter((key) => closed.has(key)),
    hideZero,
    amountsHidden,
  };
}

/** The `mt_sidebar` value for a state. */
export function serializeSidebarCookie(state: SidebarState): string {
  return [
    `open:${state.open ? 1 : 0}`,
    `planning:${state.planningOpen ? 1 : 0}`,
    `hz:${state.hideZero ? 1 : 0}`,
    `ha:${state.amountsHidden ? 1 : 0}`,
    `w:${state.width}`,
    ...GROUP_KEYS.filter((key) => state.closedGroups.includes(key)).map((key) => `${key}:0`),
  ].join(',');
}

/** The whole state from a `Cookie` header or `document.cookie`. */
export function sidebarStateFromCookies(header: string | null | undefined): SidebarState {
  return parseSidebarCookie(readCookie(header, SIDEBAR_COOKIE), readCookie(header, SHADCN_COOKIE));
}

/**
 * Stores a change in the browser, merged into what the cookie already holds, so the shell (open state and width),
 * Planning, the account groups and Hide amounts can each save their own part. Not `HttpOnly`, because the browser
 * writes it; it holds no personal data.
 */
export function updateSidebarCookie(change: Partial<SidebarState>): void {
  const state = { ...sidebarStateFromCookies(document.cookie), ...change };
  document.cookie = `${SIDEBAR_COOKIE}=${encodeURIComponent(serializeSidebarCookie(state))}; path=/; max-age=31536000; SameSite=Lax`;
}
