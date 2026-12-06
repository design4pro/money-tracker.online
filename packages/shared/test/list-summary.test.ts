import { describe, expect, it } from 'vitest';

import { allocateRefAmount, summarizeList, type SummaryRow } from '../src';

const row = (over: Partial<SummaryRow> & Pick<SummaryRow, 'type' | 'refAmount'>): SummaryRow => ({
  amount: over.refAmount,
  transferId: null,
  splits: [],
  ...over,
});

const split = (categoryId: string | null, amount: string) => ({ categoryId, amount });

describe('summarizeList', () => {
  it('is all zeros for an empty list', () => {
    expect(summarizeList([])).toEqual({ count: 0, income: '0', expense: '0', net: '0', transfers: '0' });
  });

  it('adds income and expense and takes net as income minus expense', () => {
    const rows = [
      row({ type: 'income', refAmount: '1000' }),
      row({ type: 'expense', refAmount: '12.50' }),
      row({ type: 'expense', refAmount: '3' }),
    ];
    expect(summarizeList(rows)).toEqual({ count: 3, income: '1000', expense: '15.5', net: '984.5', transfers: '0' });
  });

  it('keeps decimals exact where floats would drift', () => {
    const rows = [row({ type: 'income', refAmount: '0.1' }), row({ type: 'income', refAmount: '0.2' })];
    expect(summarizeList(rows).income).toBe('0.3');
  });

  it('has a negative net when expenses are larger', () => {
    const rows = [row({ type: 'income', refAmount: '5' }), row({ type: 'expense', refAmount: '8.25' })];
    expect(summarizeList(rows).net).toBe('-3.25');
  });

  it('counts a transfer once in transfers, never in income, expense or net, when both legs are listed', () => {
    const rows = [
      row({ type: 'expense', refAmount: '25', transferId: 't1' }),
      row({ type: 'income', refAmount: '25', transferId: 't1' }),
      row({ type: 'expense', refAmount: '4' }),
    ];
    expect(summarizeList(rows)).toEqual({ count: 2, income: '0', expense: '4', net: '-4', transfers: '25' });
  });

  it('counts a transfer once when only one leg is listed', () => {
    const rows = [row({ type: 'income', refAmount: '25', transferId: 't1' })];
    expect(summarizeList(rows)).toEqual({ count: 1, income: '0', expense: '0', net: '0', transfers: '25' });
  });

  it('adds up distinct transfers', () => {
    const rows = [
      row({ type: 'expense', refAmount: '10.1', transferId: 't1' }),
      row({ type: 'expense', refAmount: '0.2', transferId: 't2' }),
    ];
    const summary = summarizeList(rows);
    expect(summary.count).toBe(2);
    expect(summary.transfers).toBe('10.3');
  });

  describe('under a category filter', () => {
    it('counts a split transaction by the share of the matching splits only', () => {
      // 100 in the account's currency, 50 in the base currency: the food split is 60% of it.
      const rows = [
        row({ type: 'expense', amount: '100', refAmount: '50', splits: [split('food', '60'), split('home', '40')] }),
      ];
      expect(summarizeList(rows, { categoryIds: ['food'] })).toMatchObject({ count: 1, expense: '30', net: '-30' });
      expect(summarizeList(rows, { categoryIds: ['home'] }).expense).toBe('20');
      expect(summarizeList(rows, { categoryIds: ['food', 'home'] }).expense).toBe('50');
    });

    it('adds the shares of several matching splits and leaves unsplit rows whole', () => {
      const rows = [
        row({
          type: 'expense',
          amount: '10',
          refAmount: '10',
          splits: [split('a', '3'), split('a2', '3'), split('b', '4')],
        }),
        row({ type: 'expense', refAmount: '7' }),
      ];
      expect(summarizeList(rows, { categoryIds: ['a', 'a2'] }).expense).toBe('13');
    });

    it('counts a split row whole without a category filter', () => {
      const rows = [
        row({ type: 'expense', amount: '100', refAmount: '50', splits: [split('food', '60'), split('home', '40')] }),
      ];
      expect(summarizeList(rows).expense).toBe('50');
    });
  });
});

describe('allocateRefAmount', () => {
  const parts = (...amounts: string[]) => amounts.map((amount) => ({ categoryId: null, amount }));

  it('shares in proportion to the amounts', () => {
    expect(allocateRefAmount('50', '100', parts('60', '40'))).toEqual(['30', '20']);
  });

  it('gives the rounding remainder to the last part so the shares add up exactly', () => {
    expect(allocateRefAmount('10', '30', parts('10', '10', '10'))).toEqual(['3.33', '3.33', '3.34']);
  });

  it('keeps more decimals when the base amount has them', () => {
    expect(allocateRefAmount('1.0005', '3', parts('1', '2'))).toEqual(['0.3335', '0.667']);
  });
});
