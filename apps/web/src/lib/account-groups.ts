import Big from 'big.js';
import { withOwnFunds } from '~/lib/own-funds';

import { ACCOUNT_CATEGORIES, ACCOUNT_CATEGORY_GROUP_LABELS, type AccountCategory } from '@mt/shared';
import type { AccountDto } from '@mt/shared';

export type AccountGroupKey = AccountCategory | 'other';

/** A group total in one currency, as an exact decimal string. `approx` marks a sum that converted some balances. */
export interface GroupTotal {
  amount: string;
  currency: string;
  approx: boolean;
}

export interface AccountGroup {
  key: AccountGroupKey;
  label: string;
  accounts: AccountDto[];
  /** `null` when the balances cannot be added up: no base currency and more than one currency in the group. */
  total: GroupTotal | null;
}

const KNOWN = new Set<string>(ACCOUNT_CATEGORIES);

/**
 * The total of a group:
 *
 * - with a base currency, base-currency accounts add their own balance and the others their converted balance
 *   (`refCurrentBalance`), and the total is approximate if any was converted;
 * - without one, a single-currency group adds its balances exactly, and a mixed group has no total.
 */
function groupTotal(accounts: AccountDto[], baseCurrencyCode: string | null): GroupTotal | null {
  if (baseCurrencyCode) {
    let sum = new Big(0);
    let approx = false;
    for (const account of accounts) {
      if (account.currencyCode === baseCurrencyCode) sum = sum.plus(account.currentBalance);
      else {
        sum = sum.plus(account.refCurrentBalance);
        approx = true;
      }
    }
    return { amount: sum.toFixed(), currency: baseCurrencyCode, approx };
  }
  const currencies = new Set(accounts.map((account) => account.currencyCode));
  if (currencies.size !== 1) return null;
  const sum = accounts.reduce((total, account) => total.plus(account.currentBalance), new Big(0));
  return { amount: sum.toFixed(), currency: accounts[0]!.currencyCode, approx: false };
}

/**
 * Active accounts grouped by type for the sidebar: groups in `ACCOUNT_CATEGORIES` order with unknown types in
 * "Other" last, accounts by name. Totals cover every active account of the group, so `hideZero` drops zero-balance
 * rows (and groups left empty) without changing any total. `hiddenCount` is how many rows it dropped.
 *
 * With `includeCreditLimit`, every balance in the groups (rows, totals and the zero test) is the account's own
 * funds: the balance less its credit limit.
 */
export function groupAccounts({
  accounts,
  baseCurrencyCode,
  hideZero,
  includeCreditLimit = false,
}: {
  accounts: AccountDto[];
  baseCurrencyCode: string | null;
  hideZero: boolean;
  includeCreditLimit?: boolean;
}): { groups: AccountGroup[]; hiddenCount: number } {
  const byKey = new Map<AccountGroupKey, AccountDto[]>();
  for (const account of accounts) {
    if (account.status !== 'active') continue;
    const key: AccountGroupKey = KNOWN.has(account.category) ? (account.category as AccountCategory) : 'other';
    byKey.set(key, [...(byKey.get(key) ?? []), withOwnFunds(account, includeCreditLimit)]);
  }

  const groups: AccountGroup[] = [];
  let hiddenCount = 0;
  for (const key of [...ACCOUNT_CATEGORIES, 'other'] as const) {
    const members = byKey.get(key);
    if (!members) continue;
    const total = groupTotal(members, baseCurrencyCode);
    const shown = hideZero ? members.filter((account) => !new Big(account.currentBalance).eq(0)) : members;
    hiddenCount += members.length - shown.length;
    if (shown.length === 0) continue;
    groups.push({
      key,
      label: key === 'other' ? 'Other' : ACCOUNT_CATEGORY_GROUP_LABELS[key],
      accounts: [...shown].sort((a, b) => a.name.localeCompare(b.name, 'en-GB')),
      total,
    });
  }
  return { groups, hiddenCount };
}

/**
 * The accounts whose row is on screen: every account in `groups` (which already leaves out rows hidden as zero)
 * whose group is not closed.
 */
export function shownAccountIds(groups: AccountGroup[], closedGroups: readonly string[]): string[] {
  return groups
    .filter((group) => !closedGroups.includes(group.key))
    .flatMap((group) => group.accounts.map((account) => account.id));
}
