import { screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { describeFilters } from '~/components/active-filters';
import { HideAmountsProvider } from '~/components/hide-amounts';
import { TrackerFigures } from '~/components/tracker-figures';
import { TrackerRows, TrackersPanel } from '~/components/trackers-panel';

import type { TrackerDto } from '@mt/shared';

import { renderPage } from './render-page';

const TODAY = '2026-12-09';

const tracker = (name: string, over: Partial<TrackerDto> = {}): TrackerDto => ({
  id: name,
  name,
  autoAdd: true,
  categoryIds: ['food'],
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  limit: { amount: '400', currencyCode: 'USD' },
  archived: false,
  count: 12,
  expenses: '280',
  income: '0',
  spent: '280',
  usedPercent: 70,
  left: '120',
  over: false,
  rateMissing: false,
  baseCurrencyCode: 'USD',
  ...over,
});

/** 469.05 of 411.45: 114%, 57.60 over. */
const OVER = tracker('Eating out', {
  expenses: '469.05',
  spent: '469.05',
  limit: { amount: '411.45', currencyCode: 'USD' },
  usedPercent: 114,
  left: '-57.6',
  over: true,
});

const page = (ui: ReactNode, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">{ui}</div>
    </HideAmountsProvider>,
  );

const rows = (trackers: TrackerDto[]) => (
  <TrackerRows
    label="Active trackers"
    trackers={trackers}
    today={TODAY}
    baseCurrencyCode="USD"
    onEdit={() => {}}
    onView={() => {}}
    onArchive={() => {}}
    onDelete={() => {}}
  />
);

const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) });

describe('TrackerRows', () => {
  it('shows a tracker over its limit by the share, the words and the minus, not by colour alone', async () => {
    await page(rows([OVER]));
    const over = row('Eating out');
    expect(within(over).getByRole('progressbar')).toHaveAttribute('aria-valuetext', '114%');
    expect(over).toHaveTextContent('114%');
    expect(within(over).getAllByText('Over limit').length).toBeGreaterThan(0);
    expect(over).toHaveTextContent('USD 469.05');
    expect(over).toHaveTextContent('USD 411.45');
    expect(over).toHaveTextContent('−USD 57.60');
  });

  it('shows a tracker under its limit with its share and no word', async () => {
    await page(rows([tracker('Groceries')]));
    const under = row('Groceries');
    expect(under).toHaveTextContent('70%');
    expect(under).toHaveTextContent('USD 120.00');
    expect(under).not.toHaveTextContent('Over limit');
  });

  it('carries the Auto-add badge, the time status and the caption with dates and count', async () => {
    await page(rows([tracker('Groceries'), tracker('Weekend', { autoAdd: false, startDate: null, endDate: null })]));
    const auto = row('Groceries');
    expect(within(auto).getByText('Auto-add')).toBeInTheDocument();
    expect(within(auto).getByText('22 days left')).toBeInTheDocument();
    expect(auto).toHaveTextContent('1 Dec 2026 – 31 Dec 2026 · 12 transactions');
    const picked = row('Weekend');
    expect(within(picked).queryByText('Auto-add')).toBeNull();
    expect(picked).toHaveTextContent('12 transactions');
  });

  it('keeps the whole name in its title and the badges out of its line (DS1)', async () => {
    const long = 'A'.repeat(120);
    await page(rows([tracker(long)]));
    const name = screen.getByTitle(long);
    expect(name.className).toContain('truncate');
    expect(name.querySelector('[data-slot="badge"]')).toBeNull();
    for (const badge of row(long).querySelectorAll('[data-slot="badge"]'))
      expect(badge.className).toContain('shrink-0');
  });

  it('shows "—" for a limit with no exchange rate, and says which rate is missing', async () => {
    await page(
      rows([
        tracker('Trip', {
          limit: { amount: '300', currencyCode: 'EUR' },
          usedPercent: null,
          left: null,
          rateMissing: true,
        }),
      ]),
    );
    const trip = row('Trip');
    expect(within(trip).getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'no exchange rate for EUR');
    expect(trip).toHaveTextContent('EUR 300.00');
    expect(within(trip).getAllByText('No rate for EUR').length).toBeGreaterThan(0);
    expect(trip).toHaveTextContent('—');
    expect(trip).not.toHaveTextContent('Over limit');
  });

  it('has no bar and "No limit" without a limit', async () => {
    await page(rows([tracker('Weekend', { limit: null, usedPercent: null, left: null })]));
    const weekend = row('Weekend');
    expect(within(weekend).queryByRole('progressbar')).toBeNull();
    expect(weekend).toHaveTextContent('No limit');
  });

  it('hides the share and the word with the amounts, and keeps the boxes', async () => {
    await page(rows([OVER]), true);
    const over = row('Eating out');
    expect(within(over).getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'progress hidden');
    expect(over).not.toHaveTextContent('114%');
    expect(over).not.toHaveTextContent('Over limit');
    expect(over).not.toHaveTextContent('57.60');
    expect(within(over).getAllByText('amount hidden')).toHaveLength(3);
  });
});

describe('TrackersPanel', () => {
  const panel = (trackers: TrackerDto[] | null) => (
    <TrackersPanel
      trackers={trackers}
      categories={[]}
      currencies={['USD']}
      baseCurrencyCode="USD"
      loadedOn={TODAY}
      onChanged={() => {}}
    />
  );

  it('says how to start when there are no trackers', async () => {
    await page(panel([]));
    expect(screen.getByText('No trackers yet. Create one to watch spending over a date range.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New tracker' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Show trackers' })).toBeNull();
  });

  it('lists the trackers under their group headings and counts each kind in the filter', async () => {
    await page(
      panel([
        tracker('Groceries'),
        tracker('Ended', { startDate: '2026-11-01', endDate: '2026-11-30' }),
        tracker('Weekend', { autoAdd: false, startDate: null, endDate: null }),
        tracker('Old', { archived: true }),
      ]),
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Active',
      'No dates',
      'Ended',
      'Archived',
    ]);
    const filter = screen.getByRole('radiogroup', { name: 'Show trackers' });
    expect(
      within(filter)
        .getAllByRole('radio')
        .map((item) => item.textContent),
    ).toEqual(['All4', 'Auto-add3', 'Hand-picked1']);
  });

  it('says when the trackers could not be loaded', async () => {
    await page(panel(null));
    expect(screen.getByText('Trackers could not be loaded. Try again in a moment.')).toBeInTheDocument();
  });
});

describe('TrackerFigures', () => {
  it('labels the tracker figures apart from the list totals and says why they can differ', async () => {
    await page(<TrackerFigures tracker={OVER} />);
    const figures = screen.getByRole('group', { name: 'Tracker Eating out' });
    expect(figures).toHaveTextContent('Tracker spentUSD 469.05');
    expect(figures).toHaveTextContent('LimitUSD 411.45');
    expect(figures).toHaveTextContent('LeftOver limit−USD 57.60');
    expect(screen.getByText(/only by its parts in the tracker’s categories/)).toBeInTheDocument();
  });

  it('hides the figures and the word with the amounts', async () => {
    await page(<TrackerFigures tracker={OVER} />, true);
    const figures = screen.getByRole('group', { name: 'Tracker Eating out' });
    expect(figures).not.toHaveTextContent('Over limit');
    expect(figures).not.toHaveTextContent('469.05');
  });
});

describe('describeFilters', () => {
  it('names the tracker of a tracker filter', () => {
    const names = { accounts: [], categories: [], tags: [], payees: [], trackers: [OVER] };
    expect(describeFilters({ trackerId: OVER.id }, names)).toEqual([{ key: 'trackerId', text: 'Tracker: Eating out' }]);
    expect(describeFilters({ trackerId: 'gone' }, names)).toEqual([{ key: 'trackerId', text: 'Tracker: Unknown' }]);
  });
});
