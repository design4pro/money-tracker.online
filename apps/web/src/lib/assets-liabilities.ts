// Follows MoneyMatter's assets and liabilities widget (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';

import { ACCOUNT_CATEGORY_GROUP_LABELS, percentOf, type AccountCategory, type NetWorthSide } from '@mt/shared';

/** The most rows a side lists; with more account types than this, the last row is "Other". */
const MAX_ROWS = 4;

export interface SideRow {
  key: AccountCategory | 'other';
  label: string;
  /** Signed as the API gives it: below 0 for money owed. */
  amount: string;
  /** Percent of all that is held (assets) or owed (liabilities), with one decimal; null for a loan paid past 0. */
  share: number | null;
}

/** How much of a signed amount counts on a side: what is held as an asset, what is owed as a liability, else 0. */
function sizeOn(side: NetWorthSide, amount: string): Big {
  const size = side === 'assets' ? new Big(amount) : new Big(amount).times(-1);
  return size.gt(0) ? size : new Big(0);
}

/**
 * One side's account types, largest first, so the rows add up to the side's total; a type at 0 has no row. A loan paid
 * past 0 is a liability that nothing is owed on: its row comes last, with no share.
 */
export function sideRows(side: NetWorthSide, byCategory: Partial<Record<AccountCategory, string>>): SideRow[] {
  const sized = (Object.entries(byCategory) as [AccountCategory, string][])
    .filter(([, amount]) => !new Big(amount).eq(0))
    .map(([key, amount]) => ({ key, amount, size: sizeOn(side, amount) }))
    .sort((a, b) => b.size.cmp(a.size) || a.key.localeCompare(b.key));
  const sum = (values: (Big | string)[]) => values.reduce<Big>((total, value) => total.plus(value), new Big(0));
  const total = sum(sized.map(({ size }) => size));
  const row = (key: SideRow['key'], label: string, amount: string, size: Big): SideRow => ({
    key,
    label,
    amount,
    share: size.gt(0) ? percentOf(size, total) : null,
  });
  const own = sized.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS;
  const rows = sized
    .slice(0, own)
    .map(({ key, amount, size }) => row(key, ACCOUNT_CATEGORY_GROUP_LABELS[key], amount, size));
  const rest = sized.slice(own);
  if (rest.length === 0) return rows;
  const amount = sum(rest.map((entry) => entry.amount)).toFixed();
  return [...rows, row('other', 'Other', amount, sum(rest.map((entry) => entry.size)))];
}

/**
 * The two-segment bar: the percent that is held and the percent that is owed, adding up to 100; null when there is
 * neither.
 */
export function splitShares(assets: string, liabilities: string): { assets: number; liabilities: number } | null {
  const held = sizeOn('assets', assets);
  const owed = sizeOn('liabilities', liabilities);
  const total = held.plus(owed);
  if (total.eq(0)) return null;
  const share = percentOf(held, total);
  // oxlint-disable-next-line mt/money-no-float -- a rounded share for display, not an amount
  return { assets: share, liabilities: Number(new Big(100).minus(share).toFixed()) };
}
