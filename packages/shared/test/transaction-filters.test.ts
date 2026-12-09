import { describe, expect, it } from 'vitest';

import { transactionQuery, transactionSummaryQuery } from '../src/transaction-filters';

describe('transactionQuery', () => {
  it('leaves out empty filters and always sets a limit', () => {
    expect(transactionQuery({ q: '', type: undefined }).toString()).toBe('limit=50');
  });

  it('turns days into the start and the end of the UTC day', () => {
    const query = transactionQuery({ from: '2026-01-01', to: '2026-01-31' });
    expect(query.get('from')).toBe('2026-01-01T00:00:00.000Z');
    expect(query.get('to')).toBe('2026-01-31T23:59:59.999Z');
  });

  it('carries the tracker filter into the list and the summary query', () => {
    expect(transactionQuery({ trackerId: 't1' }).get('trackerId')).toBe('t1');
    expect(transactionSummaryQuery({ trackerId: 't1' }).get('trackerId')).toBe('t1');
  });

  it('keeps full timestamps and carries the cursor and the planned flag', () => {
    const query = transactionQuery(
      { from: '2026-01-01T10:00:00.000Z', isPlanned: false, trashed: true },
      { cursor: 'c' },
    );
    expect(query.get('from')).toBe('2026-01-01T10:00:00.000Z');
    expect(query.get('isPlanned')).toBe('false');
    expect(query.get('trashed')).toBe('true');
    expect(query.get('cursor')).toBe('c');
  });
});

describe('transactionSummaryQuery', () => {
  it('is the list query without the paging', () => {
    const query = transactionSummaryQuery({ type: 'expense', from: '2026-01-01', categoryId: 'c1' });
    expect(query.get('type')).toBe('expense');
    expect(query.get('from')).toBe('2026-01-01T00:00:00.000Z');
    expect(query.get('categoryId')).toBe('c1');
    expect(query.has('limit')).toBe(false);
    expect(query.has('cursor')).toBe(false);
  });
});
