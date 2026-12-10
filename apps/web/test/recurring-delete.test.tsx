import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecurringPanel } from '~/components/recurring-panel';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

const account: AccountDto = {
  id: 'a1',
  name: 'Wallet',
  category: 'general',
  status: 'active',
  currencyCode: 'USD',
  initialBalance: '0',
  currentBalance: '100',
  refCurrentBalance: '100',
  creditLimit: '0',
  refCreditLimit: '0',
  excludeFromStats: false,
};

const rent = (paymentCount: number): RecurringPaymentDto => ({
  id: 'r1',
  name: 'Rent',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  amount: '800',
  refAmount: '800',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-01',
  endDate: null,
  nextDate: '2026-02-01',
  autoRecord: false,
  variableAmount: false,
  currencyCode: 'USD',
  status: 'active',
  paymentCount,
  occurrenceTotal: null,
  kind: 'subscription',
});

async function openDelete(paymentCount: number) {
  render(<RecurringPanel rules={[rent(paymentCount)]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
  await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Rent' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  return screen.getByRole('dialog', { name: 'Delete recurring payment Rent?' });
}

describe('deleting a recurring payment', () => {
  it('says that its one transaction is kept', async () => {
    expect(await openDelete(1)).toHaveAccessibleDescription('Its 1 recorded or matched transaction is kept.');
  });

  it('says how many of its transactions are kept', async () => {
    expect(await openDelete(3)).toHaveAccessibleDescription('Its 3 recorded or matched transactions are kept.');
  });

  it('says nothing about transactions when it has none', async () => {
    const dialog = await openDelete(0);
    expect(dialog).not.toHaveTextContent('kept');
    expect(dialog).not.toHaveAttribute('aria-describedby');
  });
});
