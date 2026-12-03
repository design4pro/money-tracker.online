import { ACCOUNT_CATEGORIES } from '@mt/shared';

/**
 * What the sidebar remembers per browser. `open` comes from shadcn's own `sidebar_state` cookie; the rest from
 * `mt_sidebar`, which holds pairs such as `planning:1,hz:1,ha:0,cash:0`. Both are plain cookies so the server renders
 * the same state the browser shows.
 */
export interface SidebarState {
  /** The desktop sidebar is shown (Ctrl/Cmd+B hides it). */
  open: boolean;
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
 * The state from the `mt_sidebar` value and the `sidebar_state` value. Only known keys with `0` or `1` count; the
 * last of a repeated key wins; anything else falls back to the default.
 */
export function parseSidebarCookie(raw: string | undefined, sidebarOpen: string | undefined): SidebarState {
  let planningOpen = DEFAULT_SIDEBAR_STATE.planningOpen;
  let hideZero = DEFAULT_SIDEBAR_STATE.hideZero;
  let amountsHidden = DEFAULT_SIDEBAR_STATE.amountsHidden;
  const closed = new Set<string>();
  for (const pair of decode(raw ?? '').split(',')) {
    const [key, value, extra] = pair.split(':');
    if (extra !== undefined || (value !== '0' && value !== '1') || !key) continue;
    const on = value === '1';
    if (key === 'planning') planningOpen = on;
    else if (key === 'hz') hideZero = on;
    else if (key === 'ha') amountsHidden = on;
    else if (GROUP_KEYS.includes(key)) {
      if (on) closed.delete(key);
      else closed.add(key);
    }
  }
  return {
    open: sidebarOpen === 'false' ? false : DEFAULT_SIDEBAR_STATE.open,
    planningOpen,
    closedGroups: GROUP_KEYS.filter((key) => closed.has(key)),
    hideZero,
    amountsHidden,
  };
}

/** The `mt_sidebar` value for a state. `open` lives in shadcn's own cookie, so it is left out. */
export function serializeSidebarCookie(state: SidebarState): string {
  return [
    `planning:${state.planningOpen ? 1 : 0}`,
    `hz:${state.hideZero ? 1 : 0}`,
    `ha:${state.amountsHidden ? 1 : 0}`,
    ...GROUP_KEYS.filter((key) => state.closedGroups.includes(key)).map((key) => `${key}:0`),
  ].join(',');
}

/** The whole state from a `Cookie` header or `document.cookie`. */
export function sidebarStateFromCookies(header: string | null | undefined): SidebarState {
  return parseSidebarCookie(readCookie(header, SIDEBAR_COOKIE), readCookie(header, SHADCN_COOKIE));
}

/**
 * Stores a change in the browser, merged into what the cookie already holds, so Planning, the account groups and Hide
 * amounts can each save their own part. Not `HttpOnly`, because the browser writes it; it holds no personal data.
 */
export function updateSidebarCookie(change: Partial<Omit<SidebarState, 'open'>>): void {
  const state = { ...sidebarStateFromCookies(document.cookie), ...change };
  document.cookie = `${SIDEBAR_COOKIE}=${encodeURIComponent(serializeSidebarCookie(state))}; path=/; max-age=31536000; SameSite=Lax`;
}
