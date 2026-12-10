/** Filters of the transaction list. Dates are `YYYY-MM-DD` (UTC days) and amounts are decimal strings. */
export interface TransactionFilters {
  accountId?: string;
  trashed?: boolean;
  from?: string;
  to?: string;
  type?: 'income' | 'expense';
  /** Matches the category and its subcategories. */
  categoryId?: string;
  minAmount?: string;
  maxAmount?: string;
  q?: string;
  isPlanned?: boolean;
  tagId?: string;
  payeeId?: string;
  /** Only the members of this transaction group. */
  groupId?: string;
  /** Only the members of this tracker. */
  trackerId?: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A bare day becomes the start (`from`) or the end (`to`) of that UTC day; a full timestamp is kept as it is. */
function dayBound(value: string, bound: 'start' | 'end'): string {
  if (!DAY.test(value)) return value;
  return bound === 'start' ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`;
}

/** Query string of `GET /api/transactions`; empty filters are left out. */
export function transactionQuery(filters: TransactionFilters, extra: { cursor?: string; limit?: number } = {}) {
  const query = new URLSearchParams();
  const set = (key: string, value: string | undefined) => value && query.set(key, value);
  set('limit', String(extra.limit ?? 50));
  set('cursor', extra.cursor);
  set('accountId', filters.accountId);
  if (filters.trashed) query.set('trashed', 'true');
  set('from', filters.from && dayBound(filters.from, 'start'));
  set('to', filters.to && dayBound(filters.to, 'end'));
  set('type', filters.type);
  set('categoryId', filters.categoryId);
  set('minAmount', filters.minAmount);
  set('maxAmount', filters.maxAmount);
  set('q', filters.q);
  set('tagId', filters.tagId);
  set('payeeId', filters.payeeId);
  set('groupId', filters.groupId);
  set('trackerId', filters.trackerId);
  if (filters.isPlanned !== undefined) query.set('isPlanned', String(filters.isPlanned));
  return query;
}

/** Query string of `GET /api/transactions/summary`: the list's filters without the paging. */
export function transactionSummaryQuery(filters: TransactionFilters) {
  const query = transactionQuery(filters);
  query.delete('limit');
  return query;
}
