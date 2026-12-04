import { describe, expect, it } from 'vitest';
import { dashboardGoals, PROGRESS_HIDDEN, PROGRESS_TEXT } from '~/lib/goal-progress';

import type { GoalDto } from '@mt/shared';

const goal = (name: string, over: Partial<GoalDto> = {}): GoalDto => ({
  id: name,
  name,
  currencyCode: 'USD',
  targetAmount: '1000',
  targetDate: null,
  status: 'active',
  accounts: [],
  backed: '0',
  remaining: '1000',
  percent: 0,
  progress: 'in_progress',
  monthlyNeeded: null,
  ...over,
});

describe('dashboardGoals', () => {
  it('orders overdue, in progress by date (no date last), no accounts, then reached, ties by name', () => {
    const goals = [
      goal('Reached', { progress: 'reached' }),
      goal('Undated'),
      goal('Unlinked', { progress: 'no_accounts' }),
      goal('Later', { targetDate: '2027-06-01' }),
      goal('Late', { progress: 'overdue', targetDate: '2026-01-01' }),
      goal('A soon', { targetDate: '2027-01-01' }),
      goal('B soon', { targetDate: '2027-01-01' }),
    ];
    const { shown, more } = dashboardGoals(goals, 10);
    expect(shown.map((g) => g.name)).toEqual(['Late', 'A soon', 'B soon', 'Later', 'Undated', 'Unlinked', 'Reached']);
    expect(more).toBe(0);
  });

  it('leaves out paused and archived goals', () => {
    const { shown } = dashboardGoals([
      goal('Paused', { status: 'paused' }),
      goal('Archived', { status: 'archived' }),
      goal('Active'),
    ]);
    expect(shown.map((g) => g.name)).toEqual(['Active']);
  });

  it('shows at most 6 and counts the rest', () => {
    const goals = Array.from({ length: 9 }, (_, i) => goal(`Goal ${i}`));
    const { shown, more } = dashboardGoals(goals);
    expect(shown).toHaveLength(6);
    expect(more).toBe(3);
  });
});

describe('goal progress words', () => {
  it('names each state, and one word for them all while amounts are hidden', () => {
    expect(PROGRESS_TEXT.overdue).toBe('Past the target date');
    expect(PROGRESS_HIDDEN).toBe('Progress hidden');
  });
});
