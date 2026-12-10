// Follows MoneyMatter's trackers (AGPL-3.0, see NOTICE.md).
import Big from 'big.js';
import { z } from 'zod';

import { percentOf } from './budget-pace';
import { allocateRefAmount, type SplitPart } from './list-summary';

/** A request names at most this many categories (keeps the bound parameters few) and this many transactions. */
export const MAX_TRACKER_CATEGORIES = 100;
export const MAX_TRACKER_TRANSACTIONS = 100;

const NAME_MAX = 200;
/** Same bounds as a stored money value: 18 integer and 18 fractional digits. */
const POSITIVE_DECIMAL = /^\d{1,18}(\.\d{1,18})?$/;

/** A real `YYYY-MM-DD` day. */
const day = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'must be a real YYYY-MM-DD day');

const fields = {
  name: z.string().trim().min(1).max(NAME_MAX),
  autoAdd: z.boolean(),
  categoryIds: z.array(z.string().min(1)).max(MAX_TRACKER_CATEGORIES),
  startDate: day.nullable(),
  endDate: day.nullable(),
  limit: z
    .object({
      amount: z.string().refine((value) => POSITIVE_DECIMAL.test(value) && new Big(value).gt(0), 'must be above 0'),
      currencyCode: z.string().min(1),
    })
    .nullable(),
};

export const trackerBody = z.object({
  ...fields,
  autoAdd: fields.autoAdd.default(false),
  categoryIds: fields.categoryIds.default([]),
  startDate: fields.startDate.default(null),
  endDate: fields.endDate.default(null),
  limit: fields.limit.default(null),
});
export type TrackerBody = z.infer<typeof trackerBody>;

// No defaults: a field left out of an update stays as it is.
export const trackerPatchBody = z
  .object({ ...fields, archived: z.boolean() })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'nothing to update' });
export type TrackerPatchBody = z.infer<typeof trackerPatchBody>;

export const trackerTransactionsBody = z.object({
  transactionIds: z.array(z.string().min(1)).min(1).max(MAX_TRACKER_TRANSACTIONS),
});

/** Why a tracker with these settings cannot be saved, or null. */
export function trackerProblem(tracker: {
  autoAdd: boolean;
  categoryIds: readonly string[];
  startDate: string | null;
  endDate: string | null;
}): 'tracker_needs_category' | 'start_after_end' | null {
  if (tracker.autoAdd && tracker.categoryIds.length === 0) return 'tracker_needs_category';
  if (tracker.startDate && tracker.endDate && tracker.startDate > tracker.endDate) return 'start_after_end';
  return null;
}

/**
 * Whether an auto-add tracker follows a transaction: a split transaction through its parts only (the split replaces
 * its own category), any other through its own category. `followed` is the tracker's categories with their subtree.
 * `memberQuery` (apps/api) states the same rule in SQL.
 */
export function autoAddMatches(
  categoryId: string | null,
  splitCategoryIds: readonly (string | null)[],
  followed: ReadonlySet<string>,
): boolean {
  if (splitCategoryIds.length > 0) return splitCategoryIds.some((id) => id !== null && followed.has(id));
  return categoryId !== null && followed.has(categoryId);
}

/** A transaction that belongs to a tracker, as far as its figures need. */
export interface TrackerMember {
  type: 'income' | 'expense';
  /** Unsigned, in the account's currency; the base of the split proportions. */
  amount: string;
  /** Unsigned, in the base currency. */
  refAmount: string;
  /** Hand-picked members count whole; the others joined through the tracker's categories. */
  handPicked: boolean;
  /** Empty unless the transaction is divided between categories. */
  splits: SplitPart[];
}

export interface TrackerRow {
  type: 'income' | 'expense';
  refAmount: string;
}

/**
 * What each member adds to the figures. A hand-picked member counts whole; an auto-added split transaction counts
 * only its parts in `ruleCategoryIds` (the tracker's categories with their subcategories), by their share of the
 * base amount.
 */
export function trackerMemberRows(
  members: readonly TrackerMember[],
  ruleCategoryIds: ReadonlySet<string>,
): TrackerRow[] {
  return members.map((member) => {
    if (member.handPicked || member.splits.length === 0) return { type: member.type, refAmount: member.refAmount };
    const shares = allocateRefAmount(member.refAmount, member.amount, member.splits);
    const matching = member.splits.reduce(
      (sum, part, i) => (part.categoryId && ruleCategoryIds.has(part.categoryId) ? sum.plus(shares[i]!) : sum),
      new Big(0),
    );
    return { type: member.type, refAmount: matching.toFixed() };
  });
}

export interface TrackerFigures {
  expenses: string;
  income: string;
  /** Expenses minus income; negative when income is larger. */
  spent: string;
  /** `max(0, spent)` as a percentage of the limit, half up to one decimal; null without a usable limit. */
  usedPercent: number | null;
  /** Limit minus `max(0, spent)`, signed; null without a usable limit. */
  left: string | null;
  over: boolean;
  /** The limit is in another currency and no rate converts it. */
  rateMissing: boolean;
}

/**
 * The figures of a tracker from its counted rows. `limit` is the amount in its own currency and `rate` converts one
 * unit of it into the base currency (`'1'` for the base currency itself, `null` when no rate is known); the converted
 * limit is rounded half up to `decimals`.
 */
export function trackerFigures({
  rows,
  limit,
  rate,
  decimals = 2,
}: {
  rows: readonly TrackerRow[];
  limit: string | null;
  rate: string | null;
  decimals?: number;
}): TrackerFigures {
  let expenses = new Big(0);
  let income = new Big(0);
  for (const row of rows) {
    if (row.type === 'expense') expenses = expenses.plus(row.refAmount);
    else income = income.plus(row.refAmount);
  }
  const spent = expenses.minus(income);
  const base = { expenses: expenses.toFixed(), income: income.toFixed(), spent: spent.toFixed() };
  if (limit === null) return { ...base, usedPercent: null, left: null, over: false, rateMissing: false };
  if (rate === null) return { ...base, usedPercent: null, left: null, over: false, rateMissing: true };

  const cap = new Big(limit).times(rate).round(decimals, Big.roundHalfUp);
  const used = spent.gt(0) ? spent : new Big(0);
  const left = cap.minus(used);
  return {
    ...base,
    usedPercent: cap.gt(0) ? percentOf(used, cap) : null,
    left: left.toFixed(),
    over: left.lt(0),
    rateMissing: false,
  };
}
