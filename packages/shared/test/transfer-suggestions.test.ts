import { describe, expect, it } from 'vitest';

import {
  isTransferAmountMatch,
  transferCandidateOrder,
  transferConfidence,
  transferDateWindow,
} from '../src/transfer-suggestions';

const source = { currencyCode: 'EUR', refAmount: '100', time: '2026-03-15T12:00:00.000Z' };
const candidate = (id: string, over: Partial<typeof source> = {}) => ({ id, ...source, ...over });

const ordered = (...candidates: ReturnType<typeof candidate>[]) =>
  candidates.toSorted(transferCandidateOrder(source)).map((c) => c.id);

describe('transferCandidateOrder', () => {
  it('puts the same currency before another one, even with a worse amount and date', () => {
    expect(
      ordered(
        candidate('other', { currencyCode: 'USD' }),
        candidate('same', { refAmount: '109', time: '2026-03-25T12:00:00.000Z' }),
      ),
    ).toEqual(['same', 'other']);
  });

  it('then puts the closest base amount first, from either side, even with a worse date', () => {
    expect(
      ordered(
        candidate('five-over', { refAmount: '105' }),
        candidate('one-under', { refAmount: '99', time: '2026-03-25T12:00:00.000Z' }),
        candidate('three-over', { refAmount: '103' }),
      ),
    ).toEqual(['one-under', 'three-over', 'five-over']);
  });

  it('then puts the closest date first, before or after', () => {
    expect(
      ordered(
        candidate('week-after', { time: '2026-03-22T12:00:00.000Z' }),
        candidate('day-before', { time: '2026-03-14T12:00:00.000Z' }),
        candidate('three-days-after', { time: '2026-03-18T12:00:00.000Z' }),
      ),
    ).toEqual(['day-before', 'three-days-after', 'week-after']);
  });

  it('compares base amounts as decimals, past what a float can tell apart', () => {
    expect(
      ordered(
        candidate('further', { refAmount: '100.000000000000000002' }),
        candidate('nearer', { refAmount: '100.000000000000000001' }),
      ),
    ).toEqual(['nearer', 'further']);
  });
});

describe('isTransferAmountMatch', () => {
  it('takes base amounts up to 10% either side, the bounds included', () => {
    expect(['90', '100', '110'].map((amount) => isTransferAmountMatch('100', amount))).toEqual([true, true, true]);
    expect(['89.999999999999999999', '110.000000000000000001'].map((a) => isTransferAmountMatch('100', a))).toEqual([
      false,
      false,
    ]);
  });
});

describe('transferDateWindow', () => {
  it('covers the whole UTC days from 14 before to 14 after', () => {
    expect(transferDateWindow(new Date('2026-03-15T12:00:00.000Z'))).toEqual({
      from: new Date('2026-03-01T00:00:00.000Z'),
      to: new Date('2026-03-29T23:59:59.999Z'),
    });
  });
});

describe('transferConfidence', () => {
  /** The score of an income against the 100 EUR expense of 15 March, 50 for the amount, 30 for the date, 20 for the currency. */
  const score = (over: Partial<typeof source> = {}) => transferConfidence(source, { ...source, ...over });

  it('scores the same amount, day and currency 100', () => {
    expect(score()).toBe(100);
    expect(score({ time: '2026-03-15T23:59:59.999Z' })).toBe(100);
  });

  it('gives the amount nothing at 10% off, either side', () => {
    expect([score({ refAmount: '90' }), score({ refAmount: '110' })]).toEqual([50, 50]);
    expect(score({ refAmount: '105' })).toBe(75);
  });

  it('gives the date nothing 14 days away, before or after', () => {
    expect([score({ time: '2026-03-01T12:00:00.000Z' }), score({ time: '2026-03-29T12:00:00.000Z' })]).toEqual([
      70, 70,
    ]);
    expect(score({ time: '2026-03-22T12:00:00.000Z' })).toBe(85);
  });

  it('counts days as UTC calendar days', () => {
    // 00:00 on the 1st is 14 days before any time on the 15th.
    expect(score({ time: '2026-03-01T00:00:00.000Z' })).toBe(70);
  });

  it('gives another currency nothing for the currency', () => {
    expect(score({ currencyCode: 'USD' })).toBe(80);
  });

  it('gives an expense with a base amount of 0 the whole amount part', () => {
    expect(transferConfidence({ ...source, refAmount: '0' }, { ...source, refAmount: '0' })).toBe(100);
  });

  it('rounds to the nearest integer', () => {
    // One day away takes 30 / 14 = 2.14 off, three days 6.43, five days 10.71.
    const days = ['16', '18', '20'].map((day) => score({ time: `2026-03-${day}T12:00:00.000Z` }));
    expect(days).toEqual([98, 94, 89]);
    // 1.01 off takes 5.05 of the amount part, leaving 94.95.
    expect(score({ refAmount: '101.01' })).toBe(95);
  });
});
