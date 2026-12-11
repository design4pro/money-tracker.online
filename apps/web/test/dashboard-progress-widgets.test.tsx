import { screen, within } from '@testing-library/react';
import { cloneElement, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BudgetWidget } from '~/components/dashboard/budget-widget';
import { CreditUtilizationWidget } from '~/components/dashboard/credit-utilization-widget';
import { GoalsWidget } from '~/components/dashboard/goals-widget';
import { Meter } from '~/components/dashboard/meter';
import { RecurringWidget } from '~/components/dashboard/recurring-widget';
import { WidgetEmpty } from '~/components/dashboard/widget-empty';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { PROGRESS_HIDDEN } from '~/lib/goal-progress';

import type { AccountDto, BudgetDto, BudgetLineDto, GoalDto, RecurringPaymentDto } from '@mt/shared';

import { renderPage } from './render-page';

// jsdom has no layout, so the chart gets a fixed size in place of Recharts' ResponsiveContainer.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) =>
    cloneElement(children as ReactElement<{ width: number; height: number }>, { width: 400, height: 96 }),
}));

// The hydrated flag, off for the server render and while React hydrates, on after.
const hydration = vi.hoisted(() => ({ done: true }));
vi.mock('~/hooks/use-hydrated', () => ({ useHydrated: () => hydration.done }));
// The reader's local date, 10 Mar 2026 once hydrated, so the tests pass in every time zone.
vi.mock('~/hooks/use-local-today', () => ({ useLocalToday: () => (hydration.done ? '2026-03-10' : null) }));

const page = (ui: ReactNode, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">{ui}</div>
    </HideAmountsProvider>,
  );

describe('Meter', () => {
  it('shows the share capped at 100 on the bar, the full share as text, and its tone', async () => {
    await page(<Meter label="Food: share of budget spent" share={112} tone="expense" />);
    const bar = screen.getByRole('progressbar', { name: 'Food: share of budget spent' });
    expect(bar).toHaveAttribute('aria-valuenow', '100');
    expect(bar).toHaveAttribute('aria-valuetext', '112%');
    expect(bar.className).toContain('bg-chart-expense');
    expect(bar.parentElement).toHaveTextContent('112%');
  });

  it('draws an empty bar with "—" and the caller\'s words when there is no share', async () => {
    await page(<Meter label="Fun: share of budget spent" share={null} tone="income" valueText="no budget set" />);
    const bar = screen.getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuetext', 'no budget set');
    expect(bar.parentElement).toHaveTextContent('—');
    expect(bar.className).not.toContain('bg-chart-income');
  });

  it('hides itself while amounts are hidden: no value, no colour, an empty percent box', async () => {
    await page(<Meter label="Food: share of budget spent" share={60} tone="warning" />, true);
    const bar = screen.getByRole('progressbar');
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    expect(bar.className).not.toContain('bg-chart-warning');
    const box = bar.nextElementSibling!;
    expect(box).toBeEmptyDOMElement();
  });

  it('is the bar alone without its percent', async () => {
    await page(<Meter label="Total" share={40} percent={false} />);
    expect(screen.getByRole('progressbar').parentElement).toHaveAttribute('data-testid', 'page');
  });
});

describe('WidgetEmpty', () => {
  it('says what is missing and links to where it is fixed', async () => {
    await page(<WidgetEmpty link={{ to: '/goals', label: 'Set a goal' }}>No active goals.</WidgetEmpty>);
    expect(screen.getByText('No active goals.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set a goal' })).toHaveAttribute('href', '/goals');
  });
});

const usd: AccountDto = {
  id: 'usd',
  name: 'Checking',
  category: 'general',
  status: 'active',
  currencyCode: 'USD',
  initialBalance: '0',
  currentBalance: '0',
  refCurrentBalance: '0',
  creditLimit: '0',
  refCreditLimit: '0',
  excludeFromStats: false,
};
const eur: AccountDto = { ...usd, id: 'eur', name: 'Holiday', currencyCode: 'EUR' };

describe('RecurringWidget', () => {
  const rule = (over: Partial<RecurringPaymentDto>): RecurringPaymentDto => ({
    id: over.name ?? 'r',
    name: 'Rent',
    accountId: 'usd',
    categoryId: null,
    type: 'expense',
    amount: '1200',
    refAmount: '1200',
    note: null,
    unit: 'month',
    interval: 1,
    startDate: '2026-01-05',
    endDate: null,
    nextDate: '2026-03-05',
    autoRecord: false,
    status: 'active',
    paymentCount: 0,
    variableAmount: false,
    currencyCode: 'USD',
    occurrenceTotal: null,
    kind: 'subscription',
    ...over,
  });
  // Today is 10 Mar 2026; the data was loaded on 8 Mar, so the window follows the local date once it is known.
  const rules = [
    rule({ name: 'Rent' }),
    rule({ name: 'Phone', amount: '50', refAmount: '50', startDate: '2026-03-11', nextDate: '2026-03-11' }),
    rule({
      name: 'Salary',
      type: 'income',
      amount: '3000',
      refAmount: '3000',
      startDate: '2026-03-25',
      nextDate: '2026-03-25',
    }),
    rule({ name: 'Gym', unit: 'week', amount: '20', refAmount: '20', startDate: '2026-03-12', nextDate: '2026-03-12' }),
    rule({
      name: 'Ferry',
      accountId: 'eur',
      currencyCode: 'EUR',
      amount: '10',
      refAmount: null,
      startDate: '2026-03-20',
      nextDate: '2026-03-20',
    }),
  ];
  const widget = (list = rules) => (
    <RecurringWidget rules={list} accounts={[usd, eur]} loadedOn="2026-03-08" currency="USD" />
  );

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-10T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    hydration.done = true;
  });

  it('heads with what goes out in the next 30 days and how many payments there are', async () => {
    await page(widget());
    const region = screen.getByRole('region', { name: 'Recurring' });
    // Rent twice, Phone and Gym five times; the Ferry has no rate and the Salary comes in.
    expect(region).toHaveTextContent('Going out in the next 30 days−USD 2,550.00');
    expect(region).toHaveTextContent('10 payments · 1 overdue');
    expect(within(region).getByRole('link', { name: 'Open recurring' })).toHaveAttribute('href', '/recurring');
  });

  it('draws one series of 31 days, ticked "Today", day 15 and day 30', async () => {
    await page(widget());
    const chart = screen.getByRole('img', { name: 'Going out by day, next 30 days' });
    expect(chart.querySelectorAll('.recharts-bar')).toHaveLength(1);
    const ticks = [...chart.querySelectorAll('.recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks).toEqual(['Today', '25 Mar', '9 Apr']);
  });

  it('lists 5 payments, overdue first, then the rest with their sums and a link', async () => {
    await page(widget());
    const table = screen.getByRole('table', { name: 'Recurring payments in the next 30 days' });
    const body = within(table).getAllByRole('rowgroup')[1]!;
    const rows = within(body).getAllByRole('row');
    expect(rows.map((row) => row.querySelector('[title]')!.textContent)).toEqual([
      'Rent',
      'Phone',
      'Gym',
      'Gym',
      'Ferry',
    ]);
    expect(within(rows[0]!).getAllByText('overdue')[0]).toHaveAttribute('data-variant', 'danger');
    expect(within(rows[1]!).getAllByText('due soon')[0]).toHaveAttribute('data-variant', 'warning');
    // 12 Mar is within 3 days of today, 19 Mar is not.
    expect(within(rows[2]!).getAllByText('due soon')[0]).toBeInTheDocument();
    expect(within(rows[3]!).queryByText('due soon')).not.toBeInTheDocument();
    expect(rows[0]).toHaveTextContent('5 Mar 2026');
    expect(rows[0]).toHaveTextContent('−USD 1,200.00');

    const rest = within(table).getAllByRole('rowgroup')[2]!;
    expect(within(rest).getByRole('link', { name: '5 more on Recurring' })).toHaveAttribute('href', '/recurring');
    expect(rest).toHaveTextContent('through 9 Apr 2026');
    expect(rest).toHaveTextContent('−USD 1,260.00');
    expect(rest).toHaveTextContent('+USD 3,000.00');
  });

  it('lists a payment with no exchange rate in its own currency and says it is not counted', async () => {
    await page(widget());
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('Ferry'))!;
    expect(row).toHaveTextContent('Holiday · no exchange rate');
    expect(row).toHaveTextContent('−EUR 10.00');
    expect(screen.getByRole('region', { name: 'Recurring' })).toHaveTextContent(
      '1 payment in other currencies is not in the total or the chart: no exchange rate is stored yet.',
    );
  });

  it('shows "due soon" only once the local date is known, in a slot that is there before', async () => {
    const phone = [rule({ name: 'Phone', startDate: '2026-03-11', nextDate: '2026-03-11' })];
    hydration.done = false;
    const { unmount } = await page(widget(phone));
    // The server render counts from the load day, 8 Mar, and knows no "due soon".
    const before = screen.getAllByRole('row')[1]!;
    expect(before).not.toHaveTextContent(/overdue|due soon/);
    const slots = [...before.querySelectorAll('[data-slot="badge-slot"]')];
    expect(slots.length).toBeGreaterThan(0);
    unmount();

    hydration.done = true;
    await page(widget(phone));
    const after = screen.getAllByRole('row')[1]!;
    expect(after).toHaveTextContent('due soon');
    expect(after.querySelectorAll('[data-slot="badge-slot"]')).toHaveLength(slots.length);
  });

  it('still shows the amount in the rule’s currency when its account is gone', async () => {
    await page(
      widget([rule({ name: 'Ferry', accountId: 'gone', currencyCode: 'EUR', amount: '10', refAmount: null })]),
    );
    const row = screen.getAllByRole('row').find((r) => r.textContent?.includes('Ferry'))!;
    expect(row).toHaveTextContent('−EUR 10.00');
    expect(row).toHaveTextContent('no exchange rate');
    expect(row).not.toHaveTextContent('· no exchange rate');
  });

  it('lists each day that has money going out for screen readers, with its state', async () => {
    await page(widget());
    const days = screen.getByRole('list', { name: 'Going out by day' });
    const items = within(days)
      .getAllByRole('listitem')
      // Money puts a no-break space after the currency code.
      .map((item) => item.textContent?.replace(/\s/g, ' '));
    expect(items[0]).toBe('10 Mar 2026: −USD 1,200.00, overdue');
    expect(items[1]).toBe('11 Mar 2026: −USD 50.00, due soon');
    // Rent twice (the overdue one today), Phone once and Gym five times, each on a day of its own; the Salary comes in
    // and the Ferry has no rate.
    expect(items).toHaveLength(8);
    expect(items[2]).toBe('12 Mar 2026: −USD 20.00, due soon');
    expect(items[3]).toBe('19 Mar 2026: −USD 20.00');
  });

  it('keeps each day and its state in the screen-reader list with amounts hidden, and reads "amount hidden"', async () => {
    await page(widget(), true);
    const days = screen.getByRole('list', { name: 'Going out by day' });
    const items = within(days).getAllByRole('listitem');
    // The same 8 days as with amounts shown, in the same order, each with no figure, sign or currency.
    expect(items).toHaveLength(8);
    for (const item of items) {
      expect(item).toHaveTextContent('amount hidden');
      expect(item).not.toHaveTextContent(/USD|\d+\.\d{2}|−/);
      expect(item.querySelector('time')).toHaveAttribute('dateTime', expect.stringMatching(/^2026-0[34]-\d{2}$/));
    }
    const read = items.map((item) => item.textContent?.replace(/\s/g, ' ').replace(/•+/g, '').replace(/ +/g, ' '));
    expect(read[0]).toBe('10 Mar 2026: amount hidden, overdue');
    expect(read[1]).toBe('11 Mar 2026: amount hidden, due soon');
    expect(read[2]).toBe('12 Mar 2026: amount hidden, due soon');
    expect(read[3]).toBe('19 Mar 2026: amount hidden');
  });

  it('says so when there are no rules, or nothing in the window', async () => {
    const { unmount } = await page(widget([]));
    expect(screen.getByRole('region', { name: 'Recurring' })).toHaveTextContent('No recurring payments yet.');
    expect(screen.getByRole('link', { name: 'Add one on Recurring' })).toHaveAttribute('href', '/recurring');
    unmount();

    await page(widget([rule({ nextDate: '2026-06-01' })]));
    const region = screen.getByRole('region', { name: 'Recurring' });
    expect(region).toHaveTextContent('Nothing is due in the next 30 days.');
    expect(within(region).queryByRole('table')).not.toBeInTheDocument();
    expect(within(region).queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('BudgetWidget', () => {
  const line = (name: string, over: Partial<BudgetLineDto>): BudgetLineDto => ({
    id: name,
    name,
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
  const budget = (over: Partial<BudgetDto> = {}): BudgetDto => ({
    month: '2026-03',
    currencyCode: 'USD',
    lines: [
      line('Fun', { spent: '20', remaining: '80' }),
      line('Food', { spent: '120', remaining: '-20' }),
      line('Gifts', { assigned: '0', spent: '15', remaining: '-15' }),
      ...['A', 'B', 'C', 'D', 'E'].map((name) => line(name, { spent: '1', remaining: '99' })),
    ],
    groups: [],
    note: null,
    pace: { day: 0, days: 30, daysLeft: 30, spentPercent: null, expectedPercent: null, basis: 'elapsed', state: null },
    unbudgeted: '12.5',
    totals: { assigned: '700', carriedIn: '0', spent: '160', remaining: '540' },
    ...over,
  });

  it('heads with what is left of the month, then the lines over their budget first', async () => {
    await page(<BudgetWidget budget={budget()} month="2026-03" />);
    const region = screen.getByRole('region', { name: 'Budget' });
    expect(region).toHaveTextContent('Left in March 2026USD 540.00');
    expect(within(region).getByRole('progressbar', { name: 'Budget: share spent' })).toHaveAttribute(
      'aria-valuetext',
      '22.9%',
    );
    const table = within(region).getByRole('table', { name: 'Budget lines, March 2026' });
    for (const column of ['Spent', 'Budget', 'Left']) {
      expect(within(table).getByRole('columnheader', { name: column })).toBeInTheDocument();
    }
    const names = within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.querySelector('[title]')!.textContent);
    expect(names).toEqual(['Food', 'Gifts', 'Fun', 'A', 'B', 'C']);
    const food = within(table).getByRole('row', { name: /Food/ });
    expect(food).toHaveTextContent('120%');
    expect(food).toHaveTextContent('−USD 20.00');
    expect(within(food).getAllByText('overspent').length).toBeGreaterThan(0);
    const gifts = within(table).getByRole('row', { name: /Gifts/ });
    expect(within(gifts).getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'no budget set');
    expect(gifts).toHaveTextContent('—');

    expect(within(region).getByRole('link', { name: '2 more on Budget' })).toHaveAttribute(
      'href',
      '/budget?month=2026-03',
    );
    expect(region).toHaveTextContent('Not in any line: USD 12.50');
    expect(within(region).getByRole('link', { name: 'Open budget' })).toHaveAttribute('href', '/budget?month=2026-03');
  });

  it('says "Overspent in" when the month is over its budget', async () => {
    const over = budget({ totals: { assigned: '100', carriedIn: '0', spent: '130', remaining: '-30' } });
    await page(<BudgetWidget budget={over} month="2026-03" />);
    expect(screen.getByRole('region', { name: 'Budget' })).toHaveTextContent('Overspent in March 2026−USD 30.00');
  });

  it('hides the words, the shares and the bars while amounts are hidden', async () => {
    const over = budget({ totals: { assigned: '100', carriedIn: '0', spent: '130', remaining: '-30' } });
    await page(<BudgetWidget budget={over} month="2026-03" />, true);
    const region = screen.getByRole('region', { name: 'Budget' });
    expect(region).toHaveTextContent('Left in March 2026');
    expect(region).not.toHaveTextContent(/overspent|Overspent|%|\d,\d|USD/);
    for (const bar of within(region).getAllByRole('progressbar')) {
      expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    }
  });

  it('says when there is no budget for the month, or when it could not be loaded', async () => {
    const empty = budget({ lines: [line('Food', { assigned: '0', spent: '40', remaining: '-40' })] });
    const { unmount } = await page(<BudgetWidget budget={empty} month="2026-03" />);
    expect(screen.getByRole('region', { name: 'Budget' })).toHaveTextContent('No budget for March 2026.');
    expect(screen.getByRole('link', { name: 'Set up a budget' })).toHaveAttribute('href', '/budget?month=2026-03');
    unmount();

    await page(<BudgetWidget budget={null} month="2026-03" />);
    expect(screen.getByRole('region', { name: 'Budget' })).toHaveTextContent('The budget could not be loaded.');
  });
});

describe('GoalsWidget', () => {
  const goal = (name: string, over: Partial<GoalDto> = {}): GoalDto => ({
    id: name,
    name,
    currencyCode: 'USD',
    targetAmount: '1000',
    targetDate: null,
    status: 'active',
    accounts: [],
    backed: '500',
    remaining: '500',
    percent: 50,
    progress: 'in_progress',
    monthlyNeeded: null,
    ...over,
  });
  const goals = [
    goal('Car', { targetDate: '2027-01-15' }),
    goal('Late', { progress: 'overdue', targetDate: '2026-01-01' }),
    goal('Euro trip', {
      currencyCode: 'EUR',
      accounts: [{ accountId: 'eur', sharePercent: '100', fixedAmount: null, backed: '0', rateMissing: true }],
    }),
    goal('Paused', { status: 'paused' }),
    ...['A', 'B', 'C', 'D'].map((name) => goal(name, { progress: 'reached', percent: 100, backed: '1000' })),
  ];

  it('lists the active goals, past their date first, with progress, amounts, status and target', async () => {
    await page(<GoalsWidget goals={goals} />);
    const region = screen.getByRole('region', { name: 'Goals' });
    const list = within(region).getByRole('list', { name: 'Active goals' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('[title]')!.textContent)).toEqual([
      'Late',
      'Car',
      'Euro trip',
      'A',
      'B',
      'C',
    ]);
    expect(items[0]).toHaveTextContent('Past the target date');
    expect(items[1]).toHaveTextContent('USD 500.00 of USD 1,000.00');
    expect(items[1]).toHaveTextContent('In progressTarget 15 Jan 2027');
    expect(within(items[1]!).getByRole('progressbar', { name: 'Car: progress' })).toHaveAttribute(
      'aria-valuetext',
      '50%',
    );
    expect(items[2]).toHaveTextContent('EUR 500.00');
    expect(items[2]).toHaveTextContent('An account has no exchange rate yet and counts as zero.');
    expect(items[3]).toHaveTextContent('Reached');
    expect(within(region).getByRole('link', { name: '1 more on Goals' })).toHaveAttribute('href', '/goals');
    expect(region).not.toHaveTextContent('Paused');
  });

  it('hides the progress words and bars while amounts are hidden', async () => {
    await page(<GoalsWidget goals={[goal('Car'), goal('Unlinked', { progress: 'no_accounts' })]} />, true);
    const region = screen.getByRole('region', { name: 'Goals' });
    expect(within(region).getAllByText(PROGRESS_HIDDEN)).toHaveLength(1);
    expect(region).toHaveTextContent('No accounts linked');
    expect(region).not.toHaveTextContent(/%|USD/);
    for (const bar of within(region).getAllByRole('progressbar')) {
      expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    }
  });

  it('says so when there is no active goal', async () => {
    await page(<GoalsWidget goals={[goal('Paused', { status: 'paused' })]} />);
    expect(screen.getByRole('region', { name: 'Goals' })).toHaveTextContent('No active goals.');
    expect(screen.getByRole('link', { name: 'Set a goal' })).toHaveAttribute('href', '/goals');
  });
});

describe('CreditUtilizationWidget', () => {
  const card = (name: string, over: Partial<AccountDto>): AccountDto => ({
    ...usd,
    id: name,
    name,
    category: 'credit-card',
    creditLimit: '1000',
    refCreditLimit: '1000',
    ...over,
  });
  const accounts = [
    card('Card', { currentBalance: '-600', refCurrentBalance: '-600' }),
    card('Overdraft', {
      category: 'overdraft',
      creditLimit: '500',
      refCreditLimit: '500',
      currentBalance: '-560',
      refCurrentBalance: '-560',
    }),
    card('Euro card', {
      currencyCode: 'EUR',
      creditLimit: '200',
      refCreditLimit: '220',
      currentBalance: '-20',
      refCurrentBalance: '-22',
    }),
    usd,
  ];

  it('reads balances as the credit still available when credit limits are subtracted', async () => {
    const own = [card('Card', { currentBalance: '400', refCurrentBalance: '400' }), usd];
    await page(<CreditUtilizationWidget accounts={own} currency="USD" includeCreditLimit />);
    const region = screen.getByRole('region', { name: 'Credit utilization' });
    // 600 of 1,000 in use: the limit less the 400 still available.
    expect(region).toHaveTextContent('In use now60%');
  });

  it('heads with the share of all limits in use, then the totals and a row per account, most used first', async () => {
    await page(<CreditUtilizationWidget accounts={accounts} currency="USD" />);
    const region = screen.getByRole('region', { name: 'Credit utilization' });
    // 1,182 of 1,720.
    expect(region).toHaveTextContent('In use now68.7%');
    const figures = region.querySelector('dl')!;
    expect(figures).toHaveTextContent('UsedUSD 1,182.00');
    expect(figures).toHaveTextContent('LimitUSD 1,720.00');
    expect(figures).toHaveTextContent('AvailableUSD 538.00');
    const table = within(region).getByRole('table', { name: 'Credit accounts' });
    for (const column of ['Used', 'Limit', 'Available']) {
      expect(within(table).getByRole('columnheader', { name: column })).toBeInTheDocument();
    }
    const rows = within(table)
      .getAllByRole('rowheader')
      .map((cell) => cell.querySelector('[title]')!.textContent);
    expect(rows).toEqual(['Overdraft', 'Card', 'Euro card']);
    const overdraft = within(table).getByRole('row', { name: /Overdraft/ });
    expect(overdraft).toHaveTextContent('112%');
    expect(overdraft).toHaveTextContent('−USD 60.00');
    expect(within(overdraft).getAllByText('over limit').length).toBeGreaterThan(0);
    expect(within(table).getByRole('row', { name: /Euro card/ })).toHaveTextContent('EUR 180.00');
    expect(within(region).getByRole('link', { name: 'Open accounts' })).toHaveAttribute('href', '/accounts');
  });

  it('says "over limit" by the headline from 100%', async () => {
    await page(<CreditUtilizationWidget accounts={[accounts[1]!]} currency="USD" />);
    expect(screen.getByRole('region', { name: 'Credit utilization' })).toHaveTextContent('In use now112%over limit');
  });

  it('says "over limit" from the amounts, not the rounded share', async () => {
    // 999.96 of 1000 rounds to 100.0%, with 0.04 still available: not over the limit.
    const { unmount } = await page(
      <CreditUtilizationWidget
        accounts={[card('Card', { currentBalance: '-999.96', refCurrentBalance: '-999.96' })]}
        currency="USD"
      />,
    );
    let region = screen.getByRole('region', { name: 'Credit utilization' });
    expect(region).toHaveTextContent('In use now100%');
    expect(region).toHaveTextContent('AvailableUSD 0.04');
    expect(region).not.toHaveTextContent('over limit');
    unmount();

    // Exactly at the limit: 100%, nothing available, and no "over limit".
    const { unmount: again } = await page(
      <CreditUtilizationWidget
        accounts={[card('Card', { currentBalance: '-1000', refCurrentBalance: '-1000' })]}
        currency="USD"
      />,
    );
    region = screen.getByRole('region', { name: 'Credit utilization' });
    expect(region).toHaveTextContent('In use now100%');
    expect(region).toHaveTextContent('AvailableUSD 0.00');
    expect(region).not.toHaveTextContent('over limit');
    again();

    // A cent over it is over.
    await page(
      <CreditUtilizationWidget
        accounts={[card('Card', { currentBalance: '-1000.01', refCurrentBalance: '-1000.01' })]}
        currency="USD"
      />,
    );
    region = screen.getByRole('region', { name: 'Credit utilization' });
    expect(region).toHaveTextContent('In use now100%over limit');
    expect(within(screen.getByRole('row', { name: /Card/ })).getAllByText('over limit').length).toBeGreaterThan(0);
  });

  it('puts a row\'s "over limit" on its name\'s line as well, where it never shrinks', async () => {
    await page(<CreditUtilizationWidget accounts={accounts} currency="USD" />);
    const name = within(screen.getByRole('row', { name: /Overdraft/ })).getByRole('rowheader');
    const word = within(name).getByText('over limit');
    expect(word).toHaveClass('min-w-16', 'shrink-0', 'whitespace-nowrap', 'text-danger');
    expect(word.closest('.truncate')).toBeNull();
  });

  it('has no total when no limit has a base value', async () => {
    await page(<CreditUtilizationWidget accounts={[card('Card', { refCreditLimit: '0' })]} currency="USD" />);
    expect(screen.getByRole('region', { name: 'Credit utilization' })).toHaveTextContent('In use now—no total');
  });

  it('hides the share, the bars and "over limit" while amounts are hidden', async () => {
    await page(<CreditUtilizationWidget accounts={accounts} currency="USD" />, true);
    const region = screen.getByRole('region', { name: 'Credit utilization' });
    expect(region).toHaveTextContent('In use now••••share hidden');
    expect(region).not.toHaveTextContent(/over limit|%|USD|EUR/);
    for (const bar of within(region).getAllByRole('progressbar')) {
      expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    }
  });

  it('says so when no account has a credit limit', async () => {
    await page(<CreditUtilizationWidget accounts={[usd]} currency="USD" />);
    expect(screen.getByRole('region', { name: 'Credit utilization' })).toHaveTextContent(
      'No accounts with a credit limit.',
    );
    expect(screen.getByRole('link', { name: 'Set a limit on Accounts' })).toHaveAttribute('href', '/accounts');
  });
});
