import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringPanel } from '~/components/recurring-panel';

import type { AccountDto, OccurrenceDto, RecurringPaymentDto } from '@mt/shared';

const account = { id: 'a1', name: 'Card', currencyCode: 'PLN' } as AccountDto;

/** A variable 40 USD bill paid from the PLN account. */
const power: RecurringPaymentDto = {
  id: 'r1',
  name: 'Power',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'bill',
  amount: '40',
  refAmount: '160',
  currencyCode: 'USD',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-01',
  endDate: null,
  nextDate: '2026-02-01',
  autoRecord: false,
  variableAmount: true,
  status: 'active',
  paymentCount: 0,
  occurrenceTotal: null,
};

function listing(expected: OccurrenceDto['expected']) {
  const items: OccurrenceDto[] = [{ day: '2026-02-01', status: 'next', payment: null, expected }];
  vi.stubGlobal('fetch', async () => Response.json({ items, nextBefore: null }));
  render(<RecurringPanel rules={[power]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
}

const amountField = () =>
  within(screen.getByRole('dialog', { name: 'Record Power' })).getByRole('textbox', { name: 'Amount (PLN)' });

async function recordFromOccurrences() {
  await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Power' }));
  await userEvent.click(screen.getByRole('menuitem', { name: 'Occurrences' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Record occurrence 1 Feb 2026' }));
}

describe('the record dialog of a rule in another currency than its account', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts with the occurrence’s expected amount in the account’s currency', async () => {
    listing({ amount: '161.20', currencyCode: 'PLN' });
    await recordFromOccurrences();

    expect(amountField()).toHaveValue('161.20');
  });

  it('starts empty without a rate for the day', async () => {
    listing(null);
    await recordFromOccurrences();

    expect(amountField()).toHaveValue('');
  });

  it('never starts with the rule’s own figure when opened from the rules table', async () => {
    listing(null);
    await userEvent.click(screen.getByRole('button', { name: 'Record recurring payment Power' }));

    expect(amountField()).toHaveValue('');
  });
});
