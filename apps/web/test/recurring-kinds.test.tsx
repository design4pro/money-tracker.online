import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecurringWidget } from '~/components/dashboard/recurring-widget';
import { RecurringPanel } from '~/components/recurring-panel';
import { addDays } from '~/lib/upcoming';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

import { renderPage } from './render-page';

const account = { id: 'a1', name: 'Wallet', currencyCode: 'USD' } as AccountDto;
const today = new Date().toISOString().slice(0, 10);

const netflix: RecurringPaymentDto = {
  id: 'r1',
  name: 'Netflix',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'subscription',
  amount: '15',
  refAmount: '15',
  currencyCode: 'USD',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: addDays(today, 5),
  endDate: null,
  nextDate: addDays(today, 5),
  autoRecord: false,
  variableAmount: false,
  status: 'active',
  paymentCount: 0,
  occurrenceTotal: null,
};
const power: RecurringPaymentDto = { ...netflix, id: 'r2', name: 'Power', kind: 'bill', paymentCount: 3 };
const laptop: RecurringPaymentDto = {
  ...netflix,
  id: 'r3',
  name: 'Laptop',
  kind: 'installment',
  endDate: addDays(today, 340),
  paymentCount: 2,
  occurrenceTotal: 12,
};

function renderPanel(rules: RecurringPaymentDto[]) {
  render(<RecurringPanel rules={rules} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
}

beforeEach(() => {
  // The panel asks for suggested recurring payments; there are none here.
  vi.stubGlobal('fetch', async () => Response.json([]));
});
afterEach(() => vi.unstubAllGlobals());

const rulesTable = () => within(screen.getByRole('table', { name: 'Recurring payments' }));
const upcomingTable = () => within(screen.getByRole('table', { name: 'Upcoming recurring payments' }));

describe('the kind badge', () => {
  it.each([
    ['rules table', rulesTable],
    ['Upcoming table', upcomingTable],
  ])('names each row’s kind in the %s', (_, table) => {
    renderPanel([netflix, power, laptop]);
    for (const [name, kind] of [
      ['Netflix', 'Subscription'],
      ['Power', 'Bill'],
      ['Laptop', 'Installment'],
    ] as const) {
      const row = table().getAllByRole('row', { name: new RegExp(name) })[0]!;
      expect(within(row).getByText(kind)).toHaveAttribute('data-slot', 'badge');
    }
  });
});

describe('installment progress', () => {
  const row = (name: string) => rulesTable().getByRole('row', { name: new RegExp(name) });

  it('shows how many of the payments are paid', () => {
    renderPanel([laptop]);
    expect(row('Laptop')).toHaveTextContent('2 of 12 paid');
    expect(row('Laptop')).not.toHaveTextContent('Finished');
  });

  it('shows Finished once there is no next occurrence', () => {
    // A skipped payment uses up its slot, so a finished plan can have fewer paid than it had.
    renderPanel([{ ...laptop, nextDate: null, paymentCount: 11 }]);
    expect(row('Laptop')).toHaveTextContent('11 of 12 paid');
    expect(within(row('Laptop')).getByText('Finished')).toBeInTheDocument();
  });

  it('is not shown for another kind, even one with an end date that has passed', () => {
    const over = { nextDate: null, endDate: today, occurrenceTotal: 6 };
    renderPanel([
      { ...netflix, ...over },
      { ...power, ...over },
    ]);
    for (const name of ['Netflix', 'Power']) {
      expect(row(name)).not.toHaveTextContent(/of 6 paid|Finished/);
    }
  });
});

describe('the kind filter', () => {
  const filter = () => screen.getByRole('radiogroup', { name: 'Show recurring payments' });
  const choose = (label: string) => userEvent.click(within(filter()).getByRole('radio', { name: label }));
  /** The names of the three rules a table lists. */
  const listed = (table: ReturnType<typeof rulesTable>) =>
    ['Netflix', 'Power', 'Laptop'].filter((name) => table.queryAllByRole('row', { name: new RegExp(name) }).length > 0);

  it.each([
    ['Subscriptions', ['Netflix']],
    ['Bills', ['Power']],
    ['Installments', ['Laptop']],
  ])('narrows both tables to %s, and All brings every rule back', async (label, names) => {
    renderPanel([netflix, power, laptop]);
    await choose(label);
    expect(listed(rulesTable())).toEqual(names);
    expect(listed(upcomingTable())).toEqual(names);

    await choose('All');
    expect(listed(rulesTable())).toEqual(['Netflix', 'Power', 'Laptop']);
    expect(listed(upcomingTable())).toEqual(['Netflix', 'Power', 'Laptop']);
  });

  it('is one tab stop, moved through with the arrow keys and chosen with Space', async () => {
    renderPanel([netflix, power, laptop]);
    const radio = (name: string) => within(filter()).getByRole('radio', { name });
    expect(radio('All')).toBeChecked();
    radio('All').focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    expect(radio('Bills')).toHaveFocus();
    await userEvent.keyboard(' ');

    expect(radio('Bills')).toBeChecked();
    expect(listed(rulesTable())).toEqual(['Power']);
  });

  it('stays on the chosen kind when it is chosen again', async () => {
    renderPanel([netflix, power]);
    await choose('Bills');
    await choose('Bills');
    expect(within(filter()).getByRole('radio', { name: 'Bills' })).toBeChecked();
    expect(listed(rulesTable())).toEqual(['Power']);
  });

  it('says so when no rule is of the chosen kind, and stays there to go back', async () => {
    renderPanel([netflix]);
    await choose('Installments');
    expect(screen.getByText('No installments.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Recurring payments' })).not.toBeInTheDocument();
    // One empty message, not a second one from Upcoming.
    expect(screen.queryByRole('heading', { name: 'Upcoming' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing is due/)).not.toBeInTheDocument();
    await choose('All');
    expect(listed(rulesTable())).toEqual(['Netflix']);
  });

  it('is not offered before there is a rule', () => {
    renderPanel([]);
    expect(screen.queryByRole('radiogroup', { name: 'Show recurring payments' })).not.toBeInTheDocument();
  });

  it('is not on the dashboard widget, which lists every kind', async () => {
    await renderPage(
      <div data-testid="page">
        <RecurringWidget rules={[netflix, power, laptop]} accounts={[account]} loadedOn={today} currency="USD" />
      </div>,
    );
    expect(screen.queryByRole('radiogroup', { name: 'Show recurring payments' })).not.toBeInTheDocument();
    expect(listed(within(screen.getByRole('table', { name: 'Recurring payments in the next 30 days' })))).toEqual([
      'Netflix',
      'Power',
      'Laptop',
    ]);
  });
});
