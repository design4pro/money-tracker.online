import type { GoalDto } from '@mt/shared';

// The order follows MoneyMatter's goals widget (AGPL-3.0, see NOTICE.md).

export const PROGRESS_TEXT: Record<GoalDto['progress'], string> = {
  no_accounts: 'No accounts linked',
  in_progress: 'In progress',
  reached: 'Reached',
  overdue: 'Past the target date',
};

/**
 * While amounts are hidden, "In progress", "Reached" and "Past the target date" all read as this, so the words do not
 * tell how far a goal is or whether it was reached by its date. "No accounts linked" stays.
 */
export const PROGRESS_HIDDEN = 'Progress hidden';

const RANK: Record<GoalDto['progress'], number> = { overdue: 0, in_progress: 1, no_accounts: 2, reached: 3 };

/**
 * The goals the Dashboard shows: active ones only, those past their target date first, then those in progress by
 * target date (soonest first, none last), then those with no accounts, then the reached ones; ties by name. At most
 * `max`, and how many are left out.
 */
export function dashboardGoals(goals: GoalDto[], max = 6): { shown: GoalDto[]; more: number } {
  const active = goals.filter((goal) => goal.status === 'active');
  active.sort((a, b) => {
    const byRank = RANK[a.progress] - RANK[b.progress];
    if (byRank !== 0) return byRank;
    if (a.progress === 'in_progress' && a.targetDate !== b.targetDate) {
      if (a.targetDate === null) return 1;
      if (b.targetDate === null) return -1;
      return a.targetDate.localeCompare(b.targetDate);
    }
    return a.name.localeCompare(b.name);
  });
  return { shown: active.slice(0, max), more: Math.max(0, active.length - max) };
}
