import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiGet = vi.fn();
const apiSend = vi.fn();
vi.mock('~/lib/api-client', () => ({
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiSend: (...args: unknown[]) => apiSend(...args),
}));

import { RefundsSection } from '~/components/refunds-section';

import type { AccountDto, TransactionDto, TransactionRefundLinkDto } from '@mt/shared';

const row = (id: string, overrides: Partial<TransactionDto> = {}): TransactionDto => ({
  id,
  accountId: 'wallet',
  currencyCode: 'USD',
  categoryId: null,
  type: 'expense',
  amount: '100',
  refAmount: '100',
  note: id,
  time: '2026-03-01T12:00:00.000Z',
  transferId: null,
  originalAmount: null,
  originalCurrencyCode: null,
  transferCurrencyCode: null,
  payeeId: null,
  isPlanned: false,
  excludeFromStats: false,
  tagIds: [],
  splits: [],
  groupId: null,
  refund: null,
  recurringId: null,
  occurrenceDate: null,
  ...overrides,
});

const accounts = [
  { id: 'wallet', name: 'Wallet' },
  { id: 'savings', name: 'Savings' },
] as AccountDto[];

const link = (id: string, overrides: Partial<TransactionRefundLinkDto> = {}): TransactionRefundLinkDto => ({
  id,
  originalId: 'Shoes',
  refundId: 'Returned',
  amount: '30',
  share: '30',
  counterpart: {
    id: 'Returned',
    time: '2026-03-05T12:00:00.000Z',
    accountId: 'savings',
    amount: '40',
    currencyCode: 'EUR',
    note: 'Returned',
  },
  ...overrides,
});

const open = (transaction: TransactionDto, onChanged = vi.fn()) => {
  render(<RefundsSection transaction={transaction} accounts={accounts} onChanged={onChanged} />);
  return { onChanged, section: screen.getByRole('region', { name: 'Refunds' }) };
};

beforeEach(() => {
  apiGet.mockReset();
  apiSend.mockReset();
});

describe('Refunds section', () => {
  it('lists each link with its counterpart and the share in the refund’s currency', async () => {
    apiGet.mockResolvedValue([link('l1')]);
    const { section } = open(row('Shoes'));
    const item = await within(section).findByRole('listitem');
    expect(apiGet).toHaveBeenCalledWith('/api/transactions/Shoes/refund-links');
    expect(item).toHaveTextContent(/Returned.*5 Mar 2026.*Savings.*\+EUR\s40\.00/);
    expect(item).toHaveTextContent(/Refunds EUR\s30\.00 of this/);
  });

  it('says what a refund gives back, in its own currency', async () => {
    apiGet.mockResolvedValue([link('l1', { originalId: 'Shoes', refundId: 'Back' })]);
    const { section } = open(row('Back', { type: 'income', currencyCode: 'USD' }));
    const item = await within(section).findByRole('listitem');
    expect(item).toHaveTextContent(/−EUR\s40\.00/);
    expect(item).toHaveTextContent(/USD\s30\.00 of this refunds it/);
  });

  it('says there are none', async () => {
    apiGet.mockResolvedValue([]);
    const { section } = open(row('Shoes'));
    expect(await within(section).findByText('No refunds linked.')).toBeVisible();
  });

  it('shows why the links could not be loaded', async () => {
    apiGet.mockRejectedValue(new Error('Offline'));
    const { section } = open(row('Shoes'));
    expect(await within(section).findByRole('alert')).toHaveTextContent('Offline');
  });

  it('removes a link and moves focus to the add button', async () => {
    apiGet.mockResolvedValueOnce([link('l1')]).mockResolvedValue([]);
    apiSend.mockResolvedValue(null);
    const { section, onChanged } = open(row('Shoes'));
    await userEvent.click(await within(section).findByRole('button', { name: /^Remove refund link: Returned/ }));
    expect(apiSend).toHaveBeenCalledWith('DELETE', '/api/refund-links/l1');
    expect(await within(section).findByText('No refunds linked.')).toBeVisible();
    expect(within(section).getByRole('button', { name: 'Add a refund…' })).toHaveFocus();
    expect(onChanged).toHaveBeenCalled();
  });

  it('keeps the link and shows why when removing fails', async () => {
    apiGet.mockResolvedValue([link('l1')]);
    apiSend.mockRejectedValue(new Error('refund link l1 not found'));
    const { section } = open(row('Shoes'));
    await userEvent.click(await within(section).findByRole('button', { name: /^Remove refund link/ }));
    expect(await within(section).findByRole('alert')).toHaveTextContent('refund link l1 not found');
    expect(within(section).getByRole('listitem')).toBeVisible();
  });
});

describe('A link that is already gone', () => {
  it('leaves the list when removing it answers 404, and focus moves to the add button', async () => {
    apiGet.mockResolvedValueOnce([link('l1')]).mockResolvedValue([]);
    apiSend.mockRejectedValue(Object.assign(new Error('refund link l1 not found'), { status: 404 }));
    const { section } = open(row('Shoes'));
    await userEvent.click(await within(section).findByRole('button', { name: /^Remove refund link/ }));
    expect(await within(section).findByText('No refunds linked.')).toBeVisible();
    expect(within(section).getByRole('alert')).toHaveTextContent('refund link l1 not found');
    expect(within(section).getByRole('button', { name: 'Add a refund…' })).toHaveFocus();
  });
});

describe('Refund picker', () => {
  const returned = row('Returned', { type: 'income', accountId: 'savings', amount: '40' });
  const found = row('Gift', { type: 'income', accountId: 'savings', amount: '7' });

  /** No links yet; `Returned` is recommended and a note search finds `Gift`. */
  const answer = (path: string) => {
    if (path.endsWith('/refund-links')) return Promise.resolve([]);
    if (path.startsWith('/api/refund-links/recommendations')) return Promise.resolve([returned]);
    return Promise.resolve({ items: [found, row('Moved', { type: 'income', transferId: 't1' })], nextCursor: null });
  };

  async function openPicker(transaction = row('Shoes'), button = 'Add a refund…', title = 'Add a refund') {
    const view = open(transaction);
    await userEvent.click(within(view.section).getByRole('button', { name: button }));
    return { ...view, picker: screen.getByRole('dialog', { name: title }) };
  }

  // Braces matter: a function returned from `beforeEach` is run as its teardown.
  beforeEach(() => {
    apiGet.mockImplementation(answer);
  });

  it('shows the refunds recommended for an expense', async () => {
    const { picker } = await openPicker();
    expect(await within(picker).findByRole('option', { name: /Returned.*Savings.*\+USD\s40\.00/ })).toBeVisible();
    expect(within(picker).getByText('Suggested')).toBeVisible();
    expect(apiGet).toHaveBeenCalledWith('/api/refund-links/recommendations?transactionId=Shoes&role=original');
    expect(within(picker).getByRole('combobox', { name: 'Search notes' })).toHaveFocus();
  });

  it('shows the purchases recommended for an income', async () => {
    await openPicker(row('Back', { type: 'income' }), 'This refunds…', 'This refunds');
    expect(apiGet).toHaveBeenCalledWith('/api/refund-links/recommendations?transactionId=Back&role=refund');
  });

  it('searches real rows of the opposite type by note, leaving transfer legs out', async () => {
    const { picker } = await openPicker();
    await userEvent.type(within(picker).getByRole('combobox', { name: 'Search notes' }), 'gif');
    expect(await within(picker).findByRole('option', { name: /Gift/ })).toBeVisible();
    expect(within(picker).getAllByRole('option')).toHaveLength(1);
    const search = new URL(apiGet.mock.lastCall![0] as string, 'http://x').searchParams;
    expect(Object.fromEntries(search)).toMatchObject({ q: 'gif', type: 'income', isPlanned: 'false' });
  });

  it('links the whole refund without an amount, then closes and lists it', async () => {
    apiSend.mockResolvedValue({ id: 'l1' });
    const { picker, section, onChanged } = await openPicker();
    await userEvent.click(await within(picker).findByRole('option', { name: /Returned/ }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/refund-links', { originalId: 'Shoes', refundId: 'Returned' });
    await waitFor(() => expect(picker).not.toBeInTheDocument());
    expect(onChanged).toHaveBeenCalled();
    expect(apiGet.mock.calls.filter(([path]) => path === '/api/transactions/Shoes/refund-links')).toHaveLength(2);
    expect(within(section).getByRole('button', { name: 'Add a refund…' })).toHaveFocus();
  });

  it('links a partial amount, with this income as the refund', async () => {
    apiSend.mockResolvedValue({ id: 'l1' });
    const { picker } = await openPicker(row('Back', { type: 'income' }), 'This refunds…', 'This refunds');
    await userEvent.type(within(picker).getByRole('textbox', { name: 'Partial amount (optional)' }), ' 12.50 ');
    await userEvent.click(await within(picker).findByRole('option', { name: /Returned/ }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/refund-links', {
      originalId: 'Returned',
      refundId: 'Back',
      amount: '12.50',
    });
  });

  it('says it is saving while the link is on its way', async () => {
    apiSend.mockReturnValue(new Promise(() => {}));
    const { picker } = await openPicker();
    await userEvent.click(await within(picker).findByRole('option', { name: /Returned/ }));
    expect(within(picker).getByRole('status')).toHaveTextContent('Linking…');
  });

  it('stays open and shows the API’s message when the link is refused', async () => {
    apiSend.mockRejectedValue(new Error('these two transactions are already linked'));
    const { picker } = await openPicker();
    await userEvent.click(await within(picker).findByRole('option', { name: /Returned/ }));
    expect(await within(picker).findByRole('alert')).toHaveTextContent('these two transactions are already linked');
    expect(picker).toBeVisible();
  });

  it('says when nothing is suggested', async () => {
    apiGet.mockImplementation((path: string) => (path.startsWith('/api/refund') ? Promise.resolve([]) : answer(path)));
    const { picker } = await openPicker();
    expect(await within(picker).findByText('No suggestions. Search by note to find it.')).toBeVisible();
  });
});
