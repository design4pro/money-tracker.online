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
  /** Percent of what the side's rows add up to, with one decimal. */
  share: number;
}

/** How much of a signed amount counts on a side: what is held as an asset, what is owed as a liability, else 0. */
function sizeOn(side: NetWorthSide, amount: string): Big {
  const size = side === 'assets' ? new Big(amount) : new Big(amount).times(-1);
  return size.gt(0) ? size : new Big(0);
}

/**
 * One side's account types, largest first, each with its share. Only types that hold money (assets) or owe it
 * (liabilities) are listed, so a type at 0, and a loan paid past 0, have no row; the shares are of the rows' sum.
 */
export function sideRows(side: NetWorthSide, byCategory: Partial<Record<AccountCategory, string>>): SideRow[] {
  const sized = (Object.entries(byCategory) as [AccountCategory, string][])
    .map(([key, amount]) => ({ key, amount, size: sizeOn(side, amount) }))
    .filter(({ size }) => size.gt(0))
    .sort((a, b) => b.size.cmp(a.size) || a.key.localeCompare(b.key));
  const total = sized.reduce((sum, { size }) => sum.plus(size), new Big(0));
  const row = (key: SideRow['key'], label: string, amount: string): SideRow => ({
    key,
    label,
    amount,
    share: percentOf(sizeOn(side, amount), total),
  });
  const own = sized.length > MAX_ROWS ? MAX_ROWS - 1 : MAX_ROWS;
  const rows = sized.slice(0, own).map(({ key, amount }) => row(key, ACCOUNT_CATEGORY_GROUP_LABELS[key], amount));
  const rest = sized.slice(own);
  if (rest.length === 0) return rows;
  const other = rest.reduce((sum, { amount }) => sum.plus(amount), new Big(0));
  return [...rows, row('other', 'Other', other.toFixed())];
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
