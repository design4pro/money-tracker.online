import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { BalanceTrendWidget } from '~/components/dashboard/balance-trend-widget';
import { HideAmountsProvider } from '~/components/hide-amounts';

import type { AccountDto, BalanceHistoryDto } from '@mt/shared';

import { renderPage } from './render-page';

// jsdom has no layout, so Recharts' ResponsiveContainer would draw nothing.
vi.mock('recharts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => children,
}));

const accounts = [
  { id: 'a1', name: 'Wallet', status: 'active' },
  { id: 'a2', name: 'Old card', status: 'archived' },
  { id: 'a3', name: 'Savings', status: 'active' },
] as AccountDto[];

const history = (opening: string, balances: string[], over: Partial<BalanceHistoryDto> = {}): BalanceHistoryDto => ({
  from: '2026-03-01',
  to: '2026-03-14',
  accountId: null,
  currencyCode: 'USD',
  opening,
  points: balances.map((balance, i) => ({ date: `2026-03-${String(i + 1).padStart(2, '0')}`, balance })),
  closing: balances.at(-1) ?? opening,
  change: '0',
  ...over,
});

const widget = (dto: BalanceHistoryDto | null, account?: string) => (
  <div data-testid="page">
    <BalanceTrendWidget
      history={dto}
      month="2026-03"
      today="2026-03-14"
      currency="USD"
      accounts={accounts}
      account={account}
    />
  </div>
);

describe('BalanceTrendWidget', () => {
  it('shows the closing balance, the change since the month before and the days it changed', async () => {
    await renderPage(widget(history('1000', ['1000', '1200.5', '1200.5', '900'], { closing: '900', change: '-100' })));
    const region = screen.getByRole('region', { name: 'Balance trend' });
    expect(region).toHaveTextContent('TodayUSD 900.00');
    const change = within(region).getByRole('group', { name: 'Since 28 Feb 2026' });
    expect(change).toHaveTextContent('−USD 100.00');
    expect(within(change).getByText('−10%')).toHaveAttribute('data-variant', 'danger');
    const table = within(region).getByRole('table', { name: 'Balance by day' });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((row) => row.textContent),
    ).toEqual(['4 Mar 2026', '2 Mar 2026', '28 Feb 2026']);
    expect(within(table).getByRole('row', { name: /2 Mar 2026/ })).toHaveTextContent('USD 1,200.50');
    expect(within(region).getByRole('img', { name: 'Balance by day chart' })).toBeInTheDocument();
  });

  it('says End of the month for a month that is over, and shows no badge from an opening of 0', async () => {
    await renderPage(widget(history('0', ['0', '50'], { to: '2026-03-31', closing: '50', change: '50' })));
    const region = screen.getByRole('region', { name: 'Balance trend' });
    expect(region).toHaveTextContent('End of March 2026USD 50.00');
    expect(within(region).getByRole('group', { name: 'Since 28 Feb 2026' })).toHaveTextContent('+USD 50.00');
    expect(within(region).queryByText(/%/)).not.toBeInTheDocument();
  });

  it('keeps the rows past six in a collapsible', async () => {
    const balances = Array.from({ length: 8 }, (_, i) => String(100 + (i + 1) * 10));
    await renderPage(widget(history('100', balances, { closing: '180', change: '80' })));
    const region = screen.getByRole('region', { name: 'Balance trend' });
    expect(within(region).getAllByRole('rowheader')).toHaveLength(6);
    await userEvent.click(within(region).getByRole('button', { name: 'Show 3 earlier days' }));
    expect(within(region).getAllByRole('rowheader')).toHaveLength(9);
  });

  it('shows the empty state for no points, and for a history that is 0 throughout', async () => {
    const { unmount } = await renderPage(widget(history('0', [])));
    expect(screen.getByText('No balance history for March 2026.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add a transaction' })).toHaveAttribute('href', '/transactions');
    unmount();

    await renderPage(widget(history('0', ['0', '0'])));
    expect(screen.getByText('No balance history for March 2026.')).toBeInTheDocument();
  });

  it('compares balances as decimals: 0.00 and 0 are empty, 0.01 is not', async () => {
    const empty = 'No balance history for March 2026.';
    const { unmount } = await renderPage(widget(history('0.00', ['0.00', '0'])));
    expect(screen.getByText(empty)).toBeInTheDocument();
    unmount();

    await renderPage(widget(history('0.00', ['0.00', '0.01'])));
    expect(screen.queryByText(empty)).not.toBeInTheDocument();
  });

  it('shows the error state with the account select still there', async () => {
    await renderPage(widget(null, 'a3'));
    const region = screen.getByRole('region', { name: 'Balance trend' });
    expect(within(region).getByText('The balance trend could not be loaded.')).toBeInTheDocument();
    expect(within(region).getByRole('combobox', { name: 'Account' })).toHaveTextContent('Savings');
  });

  it('lists All accounts and the active accounts, plus a chosen archived one', async () => {
    await renderPage(widget(history('1', ['1']), 'a2'));
    const select = screen.getByRole('combobox', { name: 'Account' });
    expect(select).toHaveTextContent('Old card');
    await userEvent.click(select);
    const options = screen.getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual(['All accounts', 'Wallet', 'Old card', 'Savings']);
  });

  it('masks every amount but the percent when amounts are hidden', async () => {
    await renderPage(
      <HideAmountsProvider initialHidden>{widget(history('1000', ['1200'], { closing: '1200' }))}</HideAmountsProvider>,
    );
    const region = screen.getByRole('region', { name: 'Balance trend' });
    expect(region).not.toHaveTextContent('1,200');
    expect(region).not.toHaveTextContent('1,000');
    expect(within(region).getByText('+20%')).toBeInTheDocument();
  });
});
