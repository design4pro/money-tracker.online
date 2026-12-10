import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CashFlowSummary } from '~/components/cash-flow-summary';
import { HideAmountsProvider } from '~/components/hide-amounts';

import type { CashFlowDto } from '@mt/shared';

import { renderPage } from './render-page';

const cashFlow: CashFlowDto = {
  from: '2026-01-01',
  to: '2026-12-31',
  granularity: 'month',
  currencyCode: 'USD',
  periods: [],
  totals: { income: '1000', expense: '600', net: '400', savingsRate: 40 },
  previousFrom: '2025-01-01',
  previousTo: '2025-12-31',
  previousTotals: { income: '800', expense: '700', net: '100', savingsRate: 12.5 },
};

/** The text of a figure: its value, then its change. */
function figure(name: string) {
  const term = within(screen.getByRole('region', { name: 'Summary' })).getByText(name, { selector: 'dt' });
  return [...term.parentElement!.querySelectorAll('dd')].map((dd) => dd.textContent!.replaceAll(' ', ' '));
}

const render = (data: CashFlowDto, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">
        <CashFlowSummary cashFlow={data} />
      </div>
    </HideAmountsProvider>,
  );

describe('CashFlowSummary', () => {
  it('shows the four figures with their change and writes out the previous range', async () => {
    await render(cashFlow);

    expect(screen.getByRole('region', { name: 'Summary' })).toHaveTextContent('vs 1 Jan 2025 – 31 Dec 2025');
    expect(figure('Income')).toEqual(['+USD 1,000.00', '+25%']);
    // 600 against 700 is -14.28..%, a whole percent.
    expect(figure('Expenses')).toEqual(['−USD 600.00', '−14%']);
    expect(figure('Net')).toEqual(['+USD 400.00', '+300%']);
    // The savings rate changes in percentage points.
    expect(figure('Savings rate')).toEqual(['40%', '+27.5 pp']);
  });

  it('says "no previous data" for a previous figure of 0, with no percentage', async () => {
    await render({ ...cashFlow, previousTotals: { income: '0', expense: '0', net: '0', savingsRate: null } });

    for (const name of ['Income', 'Expenses', 'Net', 'Savings rate']) {
      expect(figure(name)[1], name).toBe('no previous data');
    }
  });

  it('shows "-" for a savings rate without income, and no change for it', async () => {
    await render({ ...cashFlow, totals: { income: '0', expense: '600', net: '-600', savingsRate: null } });

    const [value, ...change] = figure('Savings rate');
    expect(value).toBe('-no income');
    expect(change).toEqual([]);
  });

  it('keeps a previous savings rate of 0 as a real figure', async () => {
    await render({ ...cashFlow, previousTotals: { income: '700', expense: '700', net: '0', savingsRate: 0 } });

    expect(figure('Net')[1]).toBe('no previous data');
    expect(figure('Savings rate')[1]).toBe('+40 pp');
  });

  it('hides every amount, and keeps the percentages', async () => {
    await render(cashFlow, true);

    expect(screen.getByRole('region', { name: 'Summary' })).not.toHaveTextContent(/USD|1,000|600|400/);
    expect(figure('Income')[1]).toBe('+25%');
  });
});
