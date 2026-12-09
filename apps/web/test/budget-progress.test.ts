import { describe, expect, it } from 'vitest';
import { budgetTone, dashboardLines, hasBudget, lineProgress } from '~/lib/budget-progress';

import type { BudgetLineDto } from '@mt/shared';

const line = (over: Partial<BudgetLineDto> = {}): BudgetLineDto => ({
  id: over.name ?? 'Food',
  name: 'Food',
  categoryIds: [],
  carry: 'none',
  groupId: null,
  note: null,
  assigned: '100',
  carriedIn: '0',
  spent: '0',
  remaining: '100',
  ...over,
});

describe('lineProgress', () => {
  it('gives the share spent of assigned plus carried in, and marks a line over its budget', () => {
    expect(lineProgress(line({ spent: '120', remaining: '-20' }))).toEqual({ budget: '100', share: 120, over: true });
    expect(lineProgress(line({ carriedIn: '50', spent: '50', remaining: '100' }))).toEqual({
      budget: '150',
      share: 33.3,
      over: false,
    });
    expect(lineProgress(line({ assigned: '150', carriedIn: '50', spent: '50' })).share).toBe(25);
  });

  it('has no share without a budget, and a line that spends from nothing is over', () => {
    expect(lineProgress(line({ assigned: '0', spent: '10', remaining: '-10' }))).toEqual({
      budget: '0',
      share: null,
      over: true,
    });
  });

  it('counts refunds beyond the spending as 0%', () => {
    expect(lineProgress(line({ spent: '-5', remaining: '105' })).share).toBe(0);
  });

  it('rounds the share half up to one decimal', () => {
    expect(lineProgress(line({ assigned: '3', spent: '1', remaining: '2' })).share).toBe(33.3);
    expect(lineProgress(line({ assigned: '1000', spent: '666.5', remaining: '333.5' })).share).toBe(66.7);
    expect(lineProgress(line({ assigned: '2000', spent: '1', remaining: '1999' })).share).toBe(0.1);
  });
});

describe('budgetTone', () => {
  it('is expense when over, warning from 80% and income below', () => {
    expect(budgetTone({ share: 120, over: true })).toBe('expense');
    expect(budgetTone({ share: null, over: true })).toBe('expense');
    expect(budgetTone({ share: 80, over: false })).toBe('warning');
    expect(budgetTone({ share: 79.9, over: false })).toBe('income');
    expect(budgetTone({ share: null, over: false })).toBe('income');
  });
});

describe('dashboardLines', () => {
  it('puts lines over budget first, most overspent first, then the rest by share, and caps the list', () => {
    const lines = [
      line({ name: 'Low', spent: '10', remaining: '90' }),
      line({ name: 'Slightly over', spent: '105', remaining: '-5' }),
      line({ name: 'High', spent: '90', remaining: '10' }),
      line({ name: 'Far over', spent: '200', remaining: '-100' }),
      line({ name: 'None', assigned: '0', remaining: '0' }),
      line({ name: 'Mid', spent: '50', remaining: '50' }),
      line({ name: 'Mid too', spent: '50', remaining: '50' }),
      line({ name: 'Unset', assigned: '0', spent: '3', remaining: '-3' }),
    ];
    const { shown, more } = dashboardLines(lines);
    expect(shown.map((l) => l.name)).toEqual(['Far over', 'Slightly over', 'Unset', 'High', 'Mid', 'Mid too']);
    expect(more).toBe(2);
    expect(dashboardLines(lines.slice(0, 2))).toMatchObject({ more: 0 });
    expect(dashboardLines(lines, 3).shown).toHaveLength(3);
  });
});

describe('hasBudget', () => {
  it('is true once any line has something assigned or carried in for the month', () => {
    expect(hasBudget([])).toBe(false);
    // Lines exist in every month; with nothing assigned or carried in, the month has no budget even with spending.
    expect(hasBudget([line({ assigned: '0', spent: '40', remaining: '-40' }), line({ assigned: '0' })])).toBe(false);
    expect(hasBudget([line({ assigned: '0' }), line({ assigned: '0.01' })])).toBe(true);
    expect(hasBudget([line({ assigned: '0', carriedIn: '-5', remaining: '-5' })])).toBe(true);
  });
});
