import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { MoneyFlowCard } from '~/components/money-flow-card';

import type { MoneyFlowDto } from '@mt/shared';

import { renderPage } from './render-page';

const node = (
  id: string,
  kind: MoneyFlowDto['nodes'][number]['kind'],
  label: string,
  amount: string,
  shareOfIncome: number | null,
) => ({ id, kind, categoryId: null, label, amount, shareOfIncome });

const moneyFlow: MoneyFlowDto = {
  from: '2026-01-01',
  to: '2026-03-31',
  currencyCode: 'USD',
  income: '1000',
  expense: '1200',
  saved: '0',
  deficit: '200',
  nodes: [
    node('source:salary', 'source', 'Salary', '1000', 100),
    node('deficit', 'deficit', 'From savings', '200', 20),
    node('hub', 'hub', 'Total', '1200', 120),
    node('expense:rent', 'expense', 'Rent', '1190', 119),
    {
      ...node('expense:other', 'other', 'Other', '10', 1),
      folded: [
        { categoryId: 'c1', label: 'Books', amount: '9.7', shareOfIncome: 1 },
        { categoryId: 'c2', label: 'Stamps', amount: '0.3', shareOfIncome: 0 },
      ],
    },
  ],
  links: [
    { source: 'source:salary', target: 'hub', amount: '1000' },
    { source: 'deficit', target: 'hub', amount: '200' },
    { source: 'hub', target: 'expense:rent', amount: '1190' },
    { source: 'hub', target: 'expense:other', amount: '10' },
  ],
};

const render = (data: MoneyFlowDto, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">
        <MoneyFlowCard moneyFlow={data} />
      </div>
    </HideAmountsProvider>,
  );

const region = () => screen.getByRole('region', { name: 'Money flow' });
const rows = () =>
  within(within(region()).getByRole('table', { name: 'Money flow figures' }))
    .getAllByRole('row')
    .map((row) => row.textContent!.replaceAll(' ', ' '));

describe('MoneyFlowCard', () => {
  it('draws the flow and lists every node, the folded ones too, with its share of income and amount', async () => {
    await render(moneyFlow);

    expect(within(region()).getByRole('img', { name: 'Money flow chart' })).toBeInTheDocument();
    expect(rows()).toEqual([
      'NameShare of incomeAmount',
      'Money in',
      'Salary100%USD 1,000.00',
      'From savings20%USD 200.00',
      'Total120%USD 1,200.00',
      'Money out',
      'Rent119%USD 1,190.00',
      'Other1%USD 10.00',
      'Books1%USD 9.70',
      'Stamps<0.1%USD 0.30',
    ]);
  });

  it('gives no share when there is no income', async () => {
    await render({
      ...moneyFlow,
      nodes: [node('deficit', 'deficit', 'From savings', '5', null), node('hub', 'hub', 'Total', '5', null)],
      links: [{ source: 'deficit', target: 'hub', amount: '5' }],
    });

    expect(rows()).toContain('From savings—USD 5.00');
  });

  it('says so when no money moved in the range, with no chart or table', async () => {
    await render({ ...moneyFlow, income: '0', expense: '0', deficit: '0', nodes: [], links: [] });

    expect(region()).toHaveTextContent('No money flow in this range.');
    expect(within(region()).queryByRole('img')).not.toBeInTheDocument();
    expect(within(region()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('hides every amount while amounts are hidden', async () => {
    await render(moneyFlow, true);

    expect(rows()).toContain('Salary100%••••amount hidden');
    expect(region()).not.toHaveTextContent(/[A-Z]{3}\s\d/);
  });
});
