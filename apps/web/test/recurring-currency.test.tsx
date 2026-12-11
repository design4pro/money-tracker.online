import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringWidget } from '~/components/dashboard/recurring-widget';
import { RecurringPanel } from '~/components/recurring-panel';
import { addDays } from '~/lib/upcoming';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

import { renderPage } from './render-page';

const account = { id: 'a1', name: 'Card', currencyCode: 'PLN' } as AccountDto;
const today = new Date().toISOString().slice(0, 10);

/** A 12 USD subscription paid from the PLN account, due in five days. */
const streaming: RecurringPaymentDto = {
  id: 'r1',
  name: 'Streaming',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'subscription',
  amount: '12',
  refAmount: '48',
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

/** The cell's text with `Money`'s no-break space as a plain one. */
const textOf = (element: HTMLElement) => element.textContent!.replace(/\s/g, ' ');
const rowOf = (table: string) =>
  textOf(within(screen.getByRole('table', { name: table })).getByRole('row', { name: /Streaming/ }));

describe('the amount of a USD rule on a PLN account', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is in USD in the rules table and the Upcoming table', () => {
    render(<RecurringPanel rules={[streaming]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);

    for (const table of ['Recurring payments', 'Upcoming recurring payments']) {
      expect(rowOf(table)).toContain('USD 12.00');
      expect(rowOf(table)).not.toContain('PLN');
    }
  });

  it('is in USD in the dashboard widget, whose total stays in the base currency', async () => {
    await renderPage(
      <div data-testid="page">
        <RecurringWidget rules={[streaming]} accounts={[account]} loadedOn={today} currency="PLN" />
      </div>,
    );

    expect(rowOf('Recurring payments in the next 30 days')).toContain('USD 12.00');
    expect(textOf(screen.getByText('Going out in the next 30 days').nextElementSibling as HTMLElement)).toContain(
      'PLN 48.00',
    );
  });

  it('is in USD in the Occurrences dialog', async () => {
    vi.stubGlobal('fetch', async (path: string) =>
      Response.json(path === '/api/recurring/candidates' ? [] : { items: [], nextBefore: null }),
    );
    render(<RecurringPanel rules={[streaming]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Streaming' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Occurrences' }));

    const dialog = screen.getByRole('dialog', { name: 'Occurrences of Streaming' });
    expect(dialog).toHaveAccessibleDescription(/Every month.*USD\s12\.00/);
  });
});
