import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TransactionFilterBar } from '../src/components/transaction-filter-bar';

const accounts = [
  {
    id: 'a1',
    name: 'Wallet',
    category: 'general',
    status: 'active' as const,
    currencyCode: 'USD',
    initialBalance: '0',
    currentBalance: '0',
    refCurrentBalance: '0',
    creditLimit: '0',
    refCreditLimit: '0',
    excludeFromStats: false,
  },
];
const categories = [
  { id: 'c1', name: 'Food', color: '#000000', type: 'custom' as const, archived: false, parentId: null },
  { id: 'c2', name: 'Groceries', color: '#000000', type: 'custom' as const, archived: false, parentId: 'c1' },
];

describe('TransactionFilterBar', () => {
  it('applies only the fields that were filled in and keeps the trash view', async () => {
    const onApply = vi.fn();
    render(
      <TransactionFilterBar
        accounts={accounts}
        categories={categories}
        filters={{ trashed: true }}
        onApply={onApply}
      />,
    );
    await userEvent.type(screen.getByLabelText('Search notes'), ' coffee ');
    await userEvent.selectOptions(screen.getByLabelText('Filter by category'), 'c2');
    await userEvent.selectOptions(screen.getByLabelText('Planned'), 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(onApply).toHaveBeenCalledWith({
      accountId: undefined,
      from: undefined,
      to: undefined,
      type: undefined,
      categoryId: 'c2',
      minAmount: undefined,
      maxAmount: undefined,
      q: 'coffee',
      isPlanned: false,
      trashed: true,
    });
  });

  it('keeps the group the list is scoped to when other filters are applied', async () => {
    const onApply = vi.fn();
    render(
      <TransactionFilterBar
        accounts={accounts}
        categories={categories}
        filters={{ groupId: 'g1' }}
        onApply={onApply}
      />,
    );
    await userEvent.type(screen.getByLabelText('Search notes'), 'coffee');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ q: 'coffee', groupId: 'g1' }));
  });

  it('shows the category path and resets to no filters', async () => {
    const onApply = vi.fn();
    render(
      <TransactionFilterBar
        accounts={accounts}
        categories={categories}
        filters={{ q: 'x', type: 'income' }}
        onApply={onApply}
      />,
    );
    expect(screen.getByRole('option', { name: 'Food / Groceries' })).toBeInTheDocument();
    expect(screen.getByLabelText('Search notes')).toHaveValue('x');
    await userEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
    expect(onApply).toHaveBeenCalledWith({ trashed: undefined });
  });
});
