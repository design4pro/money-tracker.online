import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdjustBalancePanel } from '~/components/account-panels';
import { BudgetView } from '~/components/budget-view';
import { trendTooltipFormatter } from '~/components/charts';
import { GoalsPanel } from '~/components/goals-panel';
import { HideAmountsButton, HideAmountsProvider, useHideAmounts } from '~/components/hide-amounts';
import { Money } from '~/components/money';
import { GroupTotal } from '~/components/sidebar-accounts';
import { SplitsEditor } from '~/components/splits-editor';
import { ChartContainer, ChartTooltipContent } from '~/components/ui/chart';
import { SidebarProvider } from '~/components/ui/sidebar';

import type { AccountDto, BudgetDto, GoalDto, TransactionDto } from '@mt/shared';

// jsdom has no layout, so Recharts' ResponsiveContainer would never render the tooltip it holds.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
}));

function Hidden({ children }: { children: ReactNode }) {
  return <HideAmountsProvider initialHidden>{children}</HideAmountsProvider>;
}

afterEach(() => {
  document.cookie = 'mt_sidebar=; path=/; max-age=0';
});

describe('Money while amounts are hidden', () => {
  it('prints four dots for the eye and "amount hidden" for screen readers, with no figure or currency', () => {
    const { container } = render(
      <Hidden>
        <Money amount="-1234.5" currency="USD" />
      </Hidden>,
    );
    const money = container.querySelector('[data-slot="money"]')!;
    expect(money.textContent).toBe('••••amount hidden');
    expect(money.textContent).not.toMatch(/\d|USD/);
    expect(money).toHaveAttribute('data-masked');
    expect(within(money as HTMLElement).getByText('••••')).toHaveAttribute('aria-hidden', 'true');
    expect(within(money as HTMLElement).getByText('amount hidden')).toHaveClass('sr-only');
  });

  it.each([
    ['a negative level', { amount: '-5' }],
    ['an income flow', { amount: '5', flow: 'in' as const }],
    ['a positive change', { amount: '5', change: true }],
  ])('drops the colour of %s', (_, props) => {
    const { container } = render(
      <Hidden>
        <Money currency="USD" {...props} className="text-destructive" />
      </Hidden>,
    );
    const money = container.querySelector('[data-slot="money"]')!;
    expect(money).toHaveClass('text-subtle');
    expect(money).not.toHaveClass('text-destructive');
    expect(money).not.toHaveClass('text-success');
  });

  it("keeps the caller's layout classes", () => {
    const { container } = render(
      <Hidden>
        <Money amount="5" currency="USD" className="text-right min-w-24" />
      </Hidden>,
    );
    expect(container.querySelector('[data-slot="money"]')).toHaveClass('text-right', 'min-w-24', 'text-subtle');
  });

  it('prints the figure outside a provider', () => {
    const { container } = render(<Money amount="1234.5" currency="USD" />);
    expect(container.textContent).toMatch(/USD\s1,234\.50/);
    expect(container.querySelector('[data-slot="money"]')).not.toHaveAttribute('data-masked');
  });
});

describe('Money in a narrow box', () => {
  const money = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-slot="money"]')!;

  it('keeps the code and the figure together by default', () => {
    const { container } = render(<Money amount="97777813146.39" currency="USD" />);
    expect(money(container).textContent).toBe('USD\u00a097,777,813,146.39');
    expect(money(container)).toHaveClass('whitespace-nowrap');
    expect(money(container).getAttribute('style')).toBeNull();
  });

  it('with wrap, can break only after the currency code', () => {
    const { container } = render(<Money amount="97777813146.39" currency="USD" wrap />);
    expect(money(container).textContent).toBe('USD 97,777,813,146.39');
    expect(money(container)).toHaveClass('whitespace-normal');
  });

  it('with fit, sizes the amount by its length and the box, with a floor, and leaves a hidden amount alone', () => {
    const { container } = render(<Money amount="-1234.5" currency="USD" fit="9.5rem" />);
    // "−USD 1,234.50" is 13 characters, budgeted at 0.6em each.
    expect(money(container).style.getPropertyValue('--money-fit')).toBe('calc(9.5rem / 7.80)');
    expect(money(container).style.getPropertyValue('--money-min')).toBe('12px');

    // A long run of decimals is wider than 0.6em a character, so it is budgeted by its glyphs: 17 digits at 0.65em
    // and the point at 0.3em ("123.12345678901234", 18 characters, would be 10.80em at 0.6em each).
    const decimals = render(<Money amount="123.12345678901234" currency="PLN" code={false} exact fit="9.5rem" />);
    expect(money(decimals.container).textContent).toBe('123.12345678901234');
    expect(money(decimals.container).style.getPropertyValue('--money-fit')).toBe('calc(9.5rem / 11.35)');

    const kpi = render(<Money amount="1" currency="USD" fit="calc(100cqi - 2rem)" fitMin="14px" />);
    expect(money(kpi.container).style.getPropertyValue('--money-min')).toBe('14px');

    const hidden = render(
      <Hidden>
        <Money amount="-1234.5" currency="USD" fit="9.5rem" wrap />
      </Hidden>,
    );
    expect(money(hidden.container).getAttribute('style')).toBeNull();
    expect(money(hidden.container)).toHaveClass('whitespace-nowrap');
    expect(money(hidden.container)).not.toHaveClass('whitespace-normal');
  });
});

describe('GroupTotal while amounts are hidden', () => {
  it('leaves out "≈" and "approximately"', () => {
    const { container } = render(
      <Hidden>
        <GroupTotal total={{ amount: '1234', currency: 'PLN', approx: true }} />
      </Hidden>,
    );
    expect(container.textContent).not.toContain('≈');
    expect(container.textContent).not.toContain('approximately');
    expect(container.textContent).toContain('amount hidden');
  });
});

describe('useHideAmounts', () => {
  it('shows amounts and ignores changes outside a provider', async () => {
    function Probe() {
      const { hidden, setHidden } = useHideAmounts();
      return (
        <button type="button" onClick={() => setHidden(true)}>
          {hidden ? 'hidden' : 'shown'}
        </button>
      );
    }
    render(<Probe />);
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('button')).toHaveTextContent('shown');
    expect(document.cookie).not.toContain('ha%3A');
  });
});

describe('HideAmountsButton', () => {
  it('says what a click does, masks every amount and stores the choice', async () => {
    const { container } = render(
      <SidebarProvider>
        <HideAmountsProvider initialHidden={false}>
          <HideAmountsButton />
          <Money amount="12.5" currency="USD" />
        </HideAmountsProvider>
      </SidebarProvider>,
    );
    const button = screen.getByRole('button', { name: 'Hide amounts' });
    expect(button).not.toHaveAttribute('aria-pressed');
    expect(container.textContent).toMatch(/USD\s12\.50/);

    await userEvent.click(button);
    expect(button).toHaveAccessibleName('Show amounts');
    expect(container.querySelector('[data-slot="money"]')).toHaveAttribute('data-masked');
    expect(container.textContent).not.toMatch(/12\.50/);
    expect(document.cookie).toContain('ha%3A1');

    await userEvent.click(button);
    expect(button).toHaveAccessibleName('Hide amounts');
    expect(container.textContent).toMatch(/USD\s12\.50/);
    expect(document.cookie).toContain('ha%3A0');
  });
});

describe('the trend tooltip', () => {
  const payload = [
    { name: 'income', dataKey: 'income', value: 1234.5, payload: { text: { income: '1234.5', expense: '40' } } },
    { name: 'expense', dataKey: 'expense', value: 40, payload: { text: { income: '1234.5', expense: '40' } } },
  ];
  const tooltip = (
    <ChartContainer config={{ income: { label: 'Income' }, expense: { label: 'Expenses' } }}>
      {/* @ts-expect-error A partial Recharts payload is enough for the tooltip content. */}
      <ChartTooltipContent formatter={trendTooltipFormatter('USD')} active payload={payload} />
    </ChartContainer>
  );

  it('prints the figures through Money', () => {
    const { container } = render(tooltip);
    expect(container.textContent).toMatch(/USD\s1,234\.50/);
  });

  it('masks them while amounts are hidden', () => {
    const { container } = render(<Hidden>{tooltip}</Hidden>);
    expect(container.textContent).toContain('Income');
    expect(container.textContent).toContain('amount hidden');
    expect(container.textContent).not.toMatch(/\d/);
  });
});

describe('the Adjust balance panel', () => {
  const account: AccountDto = {
    id: 'a1',
    name: 'Wallet',
    category: 'cash',
    status: 'active',
    currencyCode: 'USD',
    initialBalance: '0',
    currentBalance: '-250.5',
    refCurrentBalance: '-250.5',
    creditLimit: '0',
    refCreditLimit: '0',
    excludeFromStats: false,
  };
  const panel = <AdjustBalancePanel account={account} onDone={() => {}} onCancel={() => {}} />;

  it('says the current balance through Money', () => {
    render(panel);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/Current balance: −USD\s250\.50\. The difference is recorded/);
  });

  it('leaves the current balance out while amounts are hidden, and keeps the field', () => {
    render(<Hidden>{panel}</Hidden>);
    const dialog = screen.getByRole('dialog');
    expect(dialog).not.toHaveTextContent('Current balance');
    expect(dialog).not.toHaveTextContent('amount hidden');
    expect(within(dialog).getByText(/^The difference is recorded/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'New balance' })).toHaveValue('-250.5');
  });
});

describe('the Budget "Assigned" cell', () => {
  const budget: BudgetDto = {
    month: '2026-12',
    currencyCode: 'USD',
    lines: [
      {
        id: 'l1',
        name: 'Food',
        categoryIds: [],
        carry: 'none',
        groupId: null,
        note: null,
        assigned: '300',
        carriedIn: '0',
        spent: '120',
        remaining: '180',
      },
    ],
    groups: [],
    note: null,
    pace: { day: 0, days: 30, daysLeft: 30, spentPercent: null, expectedPercent: null, basis: 'elapsed', state: null },
    unbudgeted: '0',
    totals: { assigned: '300', carriedIn: '0', spent: '120', remaining: '180' },
  };
  const view = <BudgetView budget={budget} categories={[]} onChanged={() => {}} />;

  it('is a field with a "Set" button while amounts show', () => {
    render(view);
    expect(screen.getByRole('textbox', { name: 'Assigned for Food' })).toHaveValue('300.00');
    expect(screen.getByRole('button', { name: 'Set Food' })).toBeInTheDocument();
  });

  it('is a masked amount without the field while amounts are hidden', () => {
    render(<Hidden>{view}</Hidden>);
    expect(screen.queryByRole('textbox', { name: 'Assigned for Food' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set Food' })).not.toBeInTheDocument();
    const row = screen.getByRole('row', { name: /^Food/ });
    expect(row.querySelectorAll('[data-masked]').length).toBeGreaterThanOrEqual(4);
    expect(row.textContent).not.toMatch(/\d/);
  });
});

describe('an overspent Budget line', () => {
  const line = {
    id: 'l',
    categoryIds: [],
    carry: 'none' as const,
    groupId: null,
    note: null,
    assigned: '100',
    carriedIn: '0',
  };
  const budget: BudgetDto = {
    month: '2026-12',
    currencyCode: 'USD',
    lines: [
      { ...line, id: 'l1', name: 'Food', spent: '140', remaining: '-40' },
      { ...line, id: 'l2', name: 'Fuel', spent: '60', remaining: '40' },
    ],
    groups: [],
    note: null,
    pace: { day: 0, days: 30, daysLeft: 30, spentPercent: null, expectedPercent: null, basis: 'elapsed', state: null },
    unbudgeted: '0',
    totals: { assigned: '200', carriedIn: '0', spent: '200', remaining: '0' },
  };
  const view = <BudgetView budget={budget} categories={[]} onChanged={() => {}} />;
  const leftCell = (name: string) =>
    screen.getByRole('row', { name: new RegExp(`^${name}`) }).querySelectorAll('td')[4]!;

  it('says "overspent" in the danger colour while amounts show', () => {
    render(view);
    expect(within(leftCell('Food')).getByText('overspent')).toHaveClass('text-destructive');
    expect(within(leftCell('Fuel')).queryByText('overspent')).not.toBeInTheDocument();
  });

  it('looks like any other line while amounts are hidden', () => {
    render(<Hidden>{view}</Hidden>);
    const food = leftCell('Food');
    const fuel = leftCell('Fuel');
    expect(within(food).queryByText('overspent')).not.toBeInTheDocument();
    expect(food.querySelector('.text-destructive')).toBeNull();
    expect(food.innerHTML).toBe(fuel.innerHTML);
    expect(food.className).toBe(fuel.className);
  });
});

describe('"Left to assign" in the splits editor', () => {
  it('keeps its figure while amounts are hidden', () => {
    const transaction: TransactionDto = {
      id: 't1',
      accountId: 'a1',
      categoryId: null,
      currencyCode: 'USD',
      amount: '100',
      refAmount: '100',
      type: 'expense',
      time: '2026-12-02T12:00:00.000Z',
      note: null,
      isPlanned: false,
      excludeFromStats: false,
      transferId: null,
      originalAmount: null,
      originalCurrencyCode: null,
      transferCurrencyCode: null,
      tagIds: [],
      payeeId: null,
      recurringId: null,
      occurrenceDate: null,
      splits: [{ id: 's1', categoryId: null, amount: '60', note: null }],
      groupId: null,
      refund: null,
    };
    render(
      <Hidden>
        <SplitsEditor transaction={transaction} categories={[]} onDone={() => {}} />
      </Hidden>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(/^Left to assign: USD\s40\.00$/);
  });
});

describe('a goal while amounts are hidden', () => {
  const goal = (over: Partial<GoalDto>): GoalDto => ({
    id: 'g1',
    name: 'Holiday',
    currencyCode: 'USD',
    targetAmount: '2000',
    targetDate: '2027-06-30',
    status: 'active',
    accounts: [],
    backed: '600',
    remaining: '1400',
    percent: 30,
    progress: 'in_progress',
    monthlyNeeded: '200',
    ...over,
  });
  const halfway = goal({});
  const reached = goal({
    id: 'g2',
    name: 'Car',
    backed: '3000',
    remaining: '0',
    percent: 100,
    progress: 'reached',
    monthlyNeeded: null,
  });

  it('shows the percentage and the progress while amounts show', () => {
    render(<GoalsPanel goals={[halfway]} accounts={[]} onChanged={() => {}} />);
    const bar = screen.getByRole('progressbar', { name: 'Progress of Holiday' });
    expect(bar).toHaveAttribute('aria-valuenow', '30');
    expect(bar).toHaveAttribute('aria-valuetext', '30%');
    expect(screen.getByText('30%')).toBeInTheDocument();
    expect(screen.getByText(/^In progress/)).toBeInTheDocument();
  });

  it('says a reached goal with a date needs nothing more, and hides that like any amount', () => {
    const { container, rerender } = render(
      <GoalsPanel goals={[halfway, reached]} accounts={[]} onChanged={() => {}} />,
    );
    const [ongoing, done] = [...container.querySelectorAll('li')];
    expect(ongoing).toHaveTextContent('Needed each month: USD 200.00');
    expect(done).toHaveTextContent('Nothing more needed');
    expect(done).not.toHaveTextContent('Needed each month');

    rerender(
      <Hidden>
        <GoalsPanel goals={[halfway, reached]} accounts={[]} onChanged={() => {}} />
      </Hidden>,
    );
    for (const card of container.querySelectorAll('li')) {
      expect(card).toHaveTextContent('Needed each month: ••••amount hidden');
      expect(card).not.toHaveTextContent('Nothing more needed');
    }
  });

  it('shows no percentage or progress value, and every goal looks the same', () => {
    const { container } = render(
      <Hidden>
        <GoalsPanel goals={[halfway, reached]} accounts={[]} onChanged={() => {}} />
      </Hidden>,
    );
    for (const name of ['Holiday', 'Car']) {
      const bar = screen.getByRole('progressbar', { name: `Progress of ${name}` });
      expect(bar).not.toHaveAttribute('aria-valuenow');
      expect(bar).not.toHaveAttribute('data-value');
      expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    }
    const cards = [...container.querySelectorAll('li')];
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.textContent).not.toMatch(/%|In progress|Reached/);
      expect(card.textContent).toContain('••••amount hidden of ••••amount hidden');
    }
    const neutral = (card: Element, own: GoalDto) => card.innerHTML.replaceAll(own.name, 'N').replaceAll(own.id, 'I');
    expect(neutral(cards[1]!, reached)).toBe(neutral(cards[0]!, halfway));
  });

  it('shows a goal past its target date like a reached goal with the same date', () => {
    const due = '2025-01-31';
    const overdue = goal({ id: 'g3', name: 'Bike', targetDate: due, progress: 'overdue', monthlyNeeded: '1400' });
    const reachedLate = { ...reached, targetDate: due };
    const { container, rerender } = render(<GoalsPanel goals={[overdue]} accounts={[]} onChanged={() => {}} />);
    expect(container).toHaveTextContent('Past the target date');

    rerender(
      <Hidden>
        <GoalsPanel goals={[overdue, reachedLate]} accounts={[]} onChanged={() => {}} />
      </Hidden>,
    );
    const cards = [...container.querySelectorAll('li')];
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      expect(card.textContent).not.toMatch(/Past the target date|Reached|In progress/);
      expect(card.textContent).toContain('Progress hidden');
    }
    const neutral = (card: Element, own: GoalDto) => card.innerHTML.replaceAll(own.name, 'N').replaceAll(own.id, 'I');
    expect(neutral(cards[1]!, reachedLate)).toBe(neutral(cards[0]!, overdue));
  });
});
