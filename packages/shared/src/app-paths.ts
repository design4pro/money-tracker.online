/**
 * The pages of the web app and the search parameters a link in an account mail may carry to them. A parameter takes a
 * closed set of values or a strict format, so such a link holds no free text: the transaction search `q` has no entry.
 * A new page or search parameter that should survive an emailed link is added here.
 */

import { PIVOT_MEASURES } from './pivot';
import { REPORT_GRANULARITIES } from './report-range';

type Params = Record<string, RegExp>;

const ID = /^([0-9a-f]{32}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_OR_INSTANT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z)?$/;
/** An id, or `none` for what has no category, tag or payee. */
const ID_OR_NONE = new RegExp(`${ID.source}|^none$`);
const AMOUNT = /^\d{1,15}(\.\d{1,8})?$/;
const BOOLEAN = /^(true|false)$/;
const oneOf = (values: readonly string[]) => new RegExp(`^(${values.join('|')})$`);

/** The report range of an Analytics tab. */
const REPORT: Params = { month: MONTH, from: DAY, to: DAY, granularity: /^(week|month|quarter|year)$/ };

const PAGES: Record<string, Params> = {
  '/': {},
  '/accounts': { add: /^true$/ },
  '/analytics': REPORT,
  '/analytics/net-worth': REPORT,
  '/analytics/reports': {
    ...REPORT,
    rows: /^(category|subcategory|payee|tag)$/,
    measure: oneOf(PIVOT_MEASURES),
    // The total, or a period's key: a year, a quarter, a month or a week's Monday.
    sort: /^(total|\d{4}(-(Q[1-4]|\d{2}(-\d{2})?))?)$/,
    order: /^asc$/,
    heatmap: /^true$/,
    change: /^true$/,
  },
  '/budget': { month: MONTH },
  '/categories': {},
  '/dashboard': { month: MONTH, months: /^12$/, account: ID },
  '/data': {},
  '/goals': {},
  '/payees': {},
  '/recurring': {},
  '/settings': {},
  '/settings/categories': {},
  '/settings/data': {},
  '/settings/payees': {},
  '/settings/sign-in': {},
  '/settings/tags': {},
  '/settings/templates': {},
  '/tags': {},
  '/trackers': {},
  '/transaction-groups': {},
  '/transactions/automations': {},
  '/transactions': {
    accountId: ID,
    categoryId: ID_OR_NONE,
    tagId: ID_OR_NONE,
    payeeId: ID_OR_NONE,
    categoryOnly: BOOLEAN,
    counted: BOOLEAN,
    measure: oneOf(PIVOT_MEASURES),
    netPeriod: oneOf(REPORT_GRANULARITIES),
    groupId: ID,
    trackerId: ID,
    trashed: BOOLEAN,
    isPlanned: BOOLEAN,
    type: /^(income|expense)$/,
    from: DAY_OR_INSTANT,
    to: DAY_OR_INSTANT,
    minAmount: AMOUNT,
    maxAmount: AMOUNT,
  },
};

/** The longest path kept: every filter of the transaction list at once stays under it. */
const MAX_LENGTH = 640;

function allows(params: Params, pair: string): boolean {
  const [entry] = new URLSearchParams(pair);
  if (!entry) return false;
  const [key, value] = entry;
  // The router quotes a string that would otherwise read as another JSON value, such as `"100"`.
  return Object.hasOwn(params, key) && params[key]!.test(value.replace(/^"(.*)"$/, '$1'));
}

/**
 * The part of `target` that is a page of the app with parameters it allows; `undefined` when `target` is not a path to
 * one of the pages.
 */
export function appPath(target: string): string | undefined {
  if (target.length > MAX_LENGTH) return undefined;
  const [beforeHash = ''] = target.split('#');
  const [rawPath = '', ...rest] = beforeHash.split('?');
  const path = rawPath.length > 1 ? rawPath.replace(/\/$/, '') : rawPath;
  if (!Object.hasOwn(PAGES, path)) return undefined;
  const query = rest
    .join('?')
    .split('&')
    .filter((pair) => allows(PAGES[path]!, pair))
    .join('&');
  return query ? `${path}?${query}` : path;
}

const VERIFIED_LOGIN = '/login?verified=1&redirect=';

/** Where the link in a verification email lands: the login page, which reports the outcome, then `path`. */
export function verificationURL(path: string): string {
  return `${VERIFIED_LOGIN}${encodeURIComponent(path)}`;
}

/** The `path` of a value that `verificationURL` built, or `undefined` for anything else. */
export function verificationTarget(url: string): string | undefined {
  if (!url.startsWith(VERIFIED_LOGIN)) return undefined;
  try {
    const path = decodeURIComponent(url.slice(VERIFIED_LOGIN.length));
    // Rebuilt and compared: a second parameter after the path is not the form's shape.
    return verificationURL(path) === url ? path : undefined;
  } catch {
    return undefined;
  }
}
