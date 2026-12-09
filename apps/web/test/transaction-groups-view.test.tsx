import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { describeFilters } from '~/components/active-filters';
import { TransactionGroupsView } from '~/components/transaction-groups-view';

import type { TransactionGroupDto } from '@mt/shared';

import { renderPage } from './render-page';

const group = (id: string, name: string, net: string, note: string | null = null): TransactionGroupDto => ({
  id,
  name,
  note,
  createdAt: '2026-01-01T00:00:00.000Z',
  dateFrom: '2026-03-01T12:00:00.000Z',
  dateTo: '2026-03-05T12:00:00.000Z',
  summary: { count: 2, income: '0', expense: '0', net, transfers: '0' },
});

const view = (groups: TransactionGroupDto[] | null, baseCurrencyCode: string | null = 'USD') => (
  <div data-testid="page">
    <TransactionGroupsView groups={groups} baseCurrencyCode={baseCurrencyCode} onChanged={vi.fn()} />
  </div>
);

describe('TransactionGroupsView', () => {
  it('shows the error state, not the empty one, when the groups could not be read', async () => {
    await renderPage(view(null));
    expect(screen.getByRole('alert')).toHaveAccessibleName('This page didn’t load');
    expect(screen.getByText('Transaction groups could not be loaded. Try again in a moment.')).toBeInTheDocument();
    expect(screen.queryByText(/No groups yet/)).not.toBeInTheDocument();
  });

  it('explains how to make a group when there is none', async () => {
    await renderPage(view([]));
    expect(
      screen.getByText('No groups yet. Select transactions in the list and choose Add to group.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('lists name, note, count, dates and the net in the base currency', async () => {
    await renderPage(view([group('a', 'Trip', '-30.30', 'Summer')]));
    const row = screen.getByRole('row', { name: /Trip/ });
    expect(row).toHaveTextContent('Summer');
    expect(row).toHaveTextContent('2 transactions');
    expect(row).toHaveTextContent('1 Mar 2026 – 5 Mar 2026');
    expect(row).toHaveTextContent('−USD 30.30');
    expect(screen.getByRole('link', { name: 'Trip' })).toHaveAttribute('href', '/transactions?groupId=a');
  });

  it('keeps the page whole without a base currency', async () => {
    await renderPage(view([group('a', 'Trip', '-30.30')], null));
    expect(screen.getByRole('row', { name: /Trip/ })).not.toHaveTextContent('USD');
  });

  it('searches by name or note and sorts by net', async () => {
    await renderPage(
      view([group('a', 'Trip', '-30.30', 'Summer'), group('b', 'Flat', '-9.99'), group('c', 'Gift', '5')]),
    );
    const names = () => screen.getAllByRole('link', { name: /^(Trip|Flat|Gift)$/ }).map((link) => link.textContent);
    await userEvent.selectOptions(screen.getByLabelText('Sort groups'), 'net-desc');
    expect(names()).toEqual(['Gift', 'Flat', 'Trip']);
    await userEvent.type(screen.getByLabelText('Search groups'), 'summ');
    expect(names()).toEqual(['Trip']);
    await userEvent.clear(screen.getByLabelText('Search groups'));
    await userEvent.type(screen.getByLabelText('Search groups'), 'nothing');
    expect(screen.getByText('No groups match this search.')).toBeInTheDocument();
  });
});

describe('describeFilters', () => {
  it('names the group of a group filter', () => {
    const names = { accounts: [], categories: [], tags: [], payees: [], groups: [group('a', 'Trip', '0')] };
    expect(describeFilters({ groupId: 'a' }, names)).toEqual([{ key: 'groupId', text: 'Group: Trip' }]);
    expect(describeFilters({ groupId: 'gone' }, names)).toEqual([{ key: 'groupId', text: 'Group: Unknown' }]);
  });
});
