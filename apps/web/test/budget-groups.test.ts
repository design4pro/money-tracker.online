import { describe, expect, it } from 'vitest';
import { budgetSections } from '~/lib/budget-groups';

import type { BudgetDto, BudgetGroupDto, BudgetLineDto } from '@mt/shared';

const line = (over: Partial<BudgetLineDto>): BudgetLineDto => ({
  id: over.name ?? 'line',
  name: 'line',
  categoryIds: [],
  carry: 'none',
  groupId: null,
  note: null,
  assigned: '0',
  carriedIn: '0',
  spent: '0',
  remaining: '0',
  ...over,
});

const zero = { assigned: '0', carriedIn: '0', spent: '0', remaining: '0' };
const group = (id: string, totals = zero): BudgetGroupDto => ({ id, name: id, totals });

const budget = (lines: BudgetLineDto[], groups: BudgetGroupDto[]): Pick<BudgetDto, 'lines' | 'groups'> => ({
  lines,
  groups,
});

describe('budgetSections', () => {
  it('gives one section without a header when there are no groups, so the list looks as before', () => {
    const lines = [line({ name: 'Food' }), line({ name: 'Fun' })];
    expect(budgetSections(budget(lines, []))).toEqual([{ key: 'lines', header: null, lines }]);
  });

  it('lists the groups in their order with their lines, then the ungrouped lines under "No group"', () => {
    const rent = line({ name: 'Rent', groupId: 'Bills' });
    const food = line({ name: 'Food', groupId: 'Everyday' });
    const fun = line({ name: 'Fun', assigned: '0.1', carriedIn: '0.2', spent: '10.10', remaining: '-9.8' });
    const gifts = line({ name: 'Gifts', assigned: '5.05', spent: '0.05', remaining: '5' });
    const sections = budgetSections(budget([fun, rent, food, gifts], [group('Bills'), group('Everyday')]));
    expect(sections.map((s) => [s.header?.name, s.lines.map((l) => l.name)])).toEqual([
      ['Bills', ['Rent']],
      ['Everyday', ['Food']],
      ['No group', ['Fun', 'Gifts']],
    ]);
    // The ungrouped subtotal adds the decimal strings exactly.
    expect(sections[2]!.header).toEqual({
      group: null,
      name: 'No group',
      totals: { assigned: '5.15', carriedIn: '0.2', spent: '10.15', remaining: '-4.8' },
    });
  });

  it('keeps a group without lines, with its own totals, and leaves out "No group" when every line has one', () => {
    const bills = group('Bills', { ...zero, assigned: '12.5' });
    const sections = budgetSections(budget([line({ name: 'Rent', groupId: 'Bills' })], [bills, group('Empty')]));
    expect(sections.map((s) => [s.header?.name, s.lines.length])).toEqual([
      ['Bills', 1],
      ['Empty', 0],
    ]);
    expect(sections[0]!.header).toEqual({ group: bills, name: 'Bills', totals: bills.totals });
  });
});
