import Big from 'big.js';

import type { BudgetDto, BudgetGroupDto, BudgetLineDto, BudgetTotalsDto } from '@mt/shared';

/** The header row of a section: a group, or "No group" (`group` null) for the lines outside every group. */
export interface SectionHeader {
  group: BudgetGroupDto | null;
  name: string;
  totals: BudgetTotalsDto;
}

export interface BudgetSection {
  key: string;
  /** `null` when the budget has no groups: its lines are listed as they always were, with no header. */
  header: SectionHeader | null;
  lines: BudgetLineDto[];
}

const FIGURES = ['assigned', 'carriedIn', 'spent', 'remaining'] as const;

/** The exact sums of the lines' figures, as decimal strings. */
function totalsOf(lines: BudgetLineDto[]): BudgetTotalsDto {
  const sum = (key: (typeof FIGURES)[number]) => lines.reduce((total, line) => total.plus(line[key]), new Big(0));
  return {
    assigned: sum('assigned').toFixed(),
    carriedIn: sum('carriedIn').toFixed(),
    spent: sum('spent').toFixed(),
    remaining: sum('remaining').toFixed(),
  };
}

/**
 * The budget's lines in sections: one per group, in the groups' order (a group without lines included), then the lines
 * outside every group under "No group", only when there are any. Without groups it is one section with no header, so
 * a budget that never used groups looks as it always did.
 */
export function budgetSections({ lines, groups }: Pick<BudgetDto, 'lines' | 'groups'>): BudgetSection[] {
  if (groups.length === 0) return [{ key: 'lines', header: null, lines }];
  const known = new Set(groups.map((group) => group.id));
  const sections: BudgetSection[] = groups.map((group) => ({
    key: group.id,
    header: { group, name: group.name, totals: group.totals },
    lines: lines.filter((line) => line.groupId === group.id),
  }));
  const ungrouped = lines.filter((line) => line.groupId === null || !known.has(line.groupId));
  if (ungrouped.length > 0) {
    sections.push({
      key: 'ungrouped',
      header: { group: null, name: 'No group', totals: totalsOf(ungrouped) },
      lines: ungrouped,
    });
  }
  return sections;
}
