import { screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TrackersWidget } from '~/components/dashboard/trackers-widget';
import { HideAmountsProvider } from '~/components/hide-amounts';

import type { TrackerDto } from '@mt/shared';

import { renderPage } from './render-page';

// The reader's local date, so the tests pass whatever day they run on.
vi.mock('~/hooks/use-local-today', () => ({ useLocalToday: () => '2026-03-10' }));

const tracker = (name: string, over: Partial<TrackerDto> = {}): TrackerDto => ({
  id: name,
  name,
  autoAdd: false,
  categoryIds: [],
  startDate: null,
  endDate: null,
  limit: { amount: '200', currencyCode: 'USD' },
  archived: false,
  count: 1,
  expenses: '50',
  income: '0',
  spent: '50',
  usedPercent: 25,
  left: '150',
  over: false,
  rateMissing: false,
  baseCurrencyCode: 'USD',
  ...over,
});

const page = (ui: ReactNode, hidden = false) =>
  renderPage(
    <HideAmountsProvider initialHidden={hidden}>
      <div data-testid="page">{ui}</div>
    </HideAmountsProvider>,
  );

const widget = () => screen.getByRole('region', { name: 'Trackers' });
const rows = () => within(widget()).getAllByRole('listitem');
const text = (element: HTMLElement) => element.textContent!.replaceAll(' ', ' ');

const TRACKERS = [
  tracker('Gifts', { limit: null, usedPercent: null, left: null, spent: '75' }),
  tracker('Trip', { spent: '260', usedPercent: 130, left: '-60', over: true }),
  tracker('Winter', { endDate: '2026-02-28' }),
  tracker('Abroad', { limit: { amount: '90', currencyCode: 'CHF' }, usedPercent: null, left: null, rateMissing: true }),
];

describe('TrackersWidget', () => {
  it('lists each tracker with its bar, "spent of limit" or spent alone, and the Trackers page\'s words', async () => {
    await page(<TrackersWidget trackers={TRACKERS} loadedOn="2026-03-10" />);
    const [trip, abroad, gifts, winter] = rows() as [HTMLElement, HTMLElement, HTMLElement, HTMLElement];

    expect(text(trip)).toContain('Trip');
    expect(within(trip).getByRole('progressbar', { name: 'Trip: share of limit used' })).toHaveAttribute(
      'aria-valuetext',
      '130%',
    );
    expect(text(trip)).toMatch(/USD 260\.00 of USD 200\.00/);
    expect(trip).toHaveTextContent('Over limit');

    expect(within(abroad).getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'no exchange rate for CHF');
    expect(abroad).toHaveTextContent('No rate for CHF');
    expect(text(abroad)).toMatch(/USD 50\.00 of CHF 90\.00/);

    expect(text(gifts)).toContain('USD 75.00');
    expect(text(gifts)).not.toContain(' of ');
    expect(within(gifts).queryByRole('progressbar')).toBeNull();

    expect(winter).toHaveTextContent('Ended');
    expect(trip).not.toHaveTextContent('Ended');
  });

  it('counts the trackers it leaves out in a link to the Trackers page', async () => {
    const many = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => tracker(name));
    await page(<TrackersWidget trackers={[...many, tracker('Old', { archived: true })]} loadedOn="2026-03-10" />);
    expect(rows()).toHaveLength(5);
    expect(within(widget()).getByRole('link', { name: '2 more on Trackers' })).toHaveAttribute('href', '/trackers');
  });

  it('links "View all" to the Trackers page', async () => {
    await page(<TrackersWidget trackers={TRACKERS} loadedOn="2026-03-10" />);
    expect(within(widget()).getByRole('link', { name: 'View all' })).toHaveAttribute('href', '/trackers');
  });

  it('with nothing to show says so and links to creating a tracker', async () => {
    await page(<TrackersWidget trackers={[tracker('Old', { archived: true })]} loadedOn="2026-03-10" />);
    expect(widget()).toHaveTextContent('No trackers to show.');
    expect(within(widget()).getByRole('link', { name: 'Create a tracker' })).toHaveAttribute('href', '/trackers');
  });

  it('says when the trackers could not be loaded', async () => {
    await page(<TrackersWidget trackers={null} loadedOn="2026-03-10" />);
    expect(widget()).toHaveTextContent('Trackers could not be loaded.');
  });

  it('hides every figure, bar and over-limit word while amounts are hidden', async () => {
    await page(<TrackersWidget trackers={TRACKERS} loadedOn="2026-03-10" />, true);
    expect(text(widget())).not.toMatch(/\d|Over limit|No rate/);
    for (const bar of within(widget()).getAllByRole('progressbar')) {
      expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
    }
    expect(widget()).toHaveTextContent('Ended');
  });
});
