import { screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { AssetsLiabilitiesWidget } from '~/components/dashboard/assets-liabilities-widget';
import { HideAmountsProvider } from '~/components/hide-amounts';

import type { NetWorthHistoryDto, NetWorthPointDto } from '@mt/shared';

import { renderPage } from './render-page';

const history = (point: Partial<NetWorthPointDto> = {}): NetWorthHistoryDto => ({
  from: '2026-03-10',
  to: '2026-03-10',
  granularity: 'week',
  currencyCode: 'USD',
  points: [
    {
      date: '2026-03-10',
      netWorth: '600',
      assets: '800',
      liabilities: '-200',
      byCategory: {},
      byCategoryBySide: {
        assets: { cash: '50', saving: '500', 'current-account': '250' },
        liabilities: { 'credit-card': '-50', loan: '-150' },
      },
      ...point,
    },
  ],
  change: '0',
  changePercent: 0,
});

const page = (ui: ReactNode, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">{ui}</div>
    </HideAmountsProvider>,
  );

const widget = () => screen.getByRole('region', { name: 'Assets and liabilities' });
const text = (element: HTMLElement) => element.textContent!.replaceAll('\u00a0', ' ');
/** The rows of one side's category list, each as its text. */
const rows = (name: string) => within(within(widget()).getByRole('list', { name })).getAllByRole('listitem').map(text);
const figure = (term: string) => text(within(widget()).getByText(term, { selector: 'dt' }).parentElement!);

describe('AssetsLiabilitiesWidget', () => {
  it("shows today's assets, liabilities and net worth, and the split as a bar", async () => {
    await page(<AssetsLiabilitiesWidget history={history()} />);

    expect(figure('Assets')).toBe('AssetsUSD 800.00');
    expect(figure('Liabilities')).toBe('Liabilities−USD 200.00');
    expect(figure('Net worth')).toBe('Net worthUSD 600.00');
    expect(within(widget()).getByRole('img', { name: 'Assets 80%, liabilities 20%' })).toBeInTheDocument();
  });

  it('lists the account types on each side, largest first, with their share of that side', async () => {
    await page(<AssetsLiabilitiesWidget history={history()} />);

    expect(rows('Assets by account type')).toEqual([
      'Savings62.5%USD 500.00',
      'Current accounts31.3%USD 250.00',
      'Cash6.3%USD 50.00',
    ]);
    expect(rows('Liabilities by account type')).toEqual(['Loans75%−USD 150.00', 'Credit cards25%−USD 50.00']);
  });

  it('shows four account types as they are, and sums the rest into "Other" beyond that', async () => {
    const assets = { saving: '40', cash: '30', 'current-account': '20', bonus: '6', crypto: '4' };
    await page(
      <AssetsLiabilitiesWidget
        history={history({
          netWorth: '90',
          assets: '100',
          liabilities: '-10',
          byCategoryBySide: {
            assets,
            liabilities: { loan: '-4', 'credit-card': '-3', overdraft: '-2', general: '-1' },
          },
        })}
      />,
    );

    expect(rows('Assets by account type')).toEqual([
      'Savings40%USD 40.00',
      'Cash30%USD 30.00',
      'Current accounts20%USD 20.00',
      'Other10%USD 10.00',
    ]);
    expect(rows('Liabilities by account type')).toHaveLength(4);
  });

  it('keeps a loan paid past zero as a row without a share, so the rows add up to the side', async () => {
    await page(
      <AssetsLiabilitiesWidget
        history={history({
          netWorth: '89.75',
          assets: '100',
          liabilities: '-10.25',
          byCategoryBySide: {
            assets: { cash: '100', 'credit-card': '0' },
            liabilities: { loan: '20', 'current-account': '-30.05', 'credit-card': '-0.2' },
          },
        })}
      />,
    );

    // An account type at 0 has no row.
    expect(rows('Assets by account type')).toEqual(['Cash100%USD 100.00']);
    // The shares are of what is owed.
    expect(rows('Liabilities by account type')).toEqual([
      'Current accounts99.3%−USD 30.05',
      'Credit cards0.7%−USD 0.20',
      'Loans—no shareUSD 20.00',
    ]);
  });

  it('lists a loan paid past zero when nothing else is on its side', async () => {
    await page(
      <AssetsLiabilitiesWidget
        history={history({
          netWorth: '120',
          assets: '100',
          liabilities: '20',
          byCategoryBySide: { assets: { cash: '100' }, liabilities: { loan: '20' } },
        })}
      />,
    );

    expect(rows('Liabilities by account type')).toEqual(['Loans—no shareUSD 20.00']);
    expect(within(widget()).getByRole('img', { name: 'Assets 100%, liabilities 0%' })).toBeInTheDocument();
  });

  it('draws an empty bar when there is nothing on either side', async () => {
    await page(
      <AssetsLiabilitiesWidget
        history={history({
          netWorth: '0',
          assets: '0',
          liabilities: '0',
          byCategoryBySide: { assets: {}, liabilities: {} },
        })}
      />,
    );

    expect(within(widget()).getByRole('img', { name: 'Nothing held or owed' })).toBeInTheDocument();
    expect(text(widget())).toContain('Nothing held.');
    expect(text(widget())).toContain('Nothing owed.');
  });

  it('hides every figure, the shares and the bar included, while amounts are hidden', async () => {
    await page(<AssetsLiabilitiesWidget history={history()} />, true);

    expect(text(widget())).not.toMatch(/\d|USD|−/);
    expect(within(widget()).getByRole('img', { name: 'Split hidden' })).toBeInTheDocument();
  });

  it('says so when the figures could not be loaded', async () => {
    await page(<AssetsLiabilitiesWidget history={null} />);

    expect(text(widget())).toContain('Assets and liabilities could not be loaded.');
  });
});
