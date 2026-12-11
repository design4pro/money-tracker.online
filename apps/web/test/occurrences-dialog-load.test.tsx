import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { OccurrencesDialog } from '~/components/occurrences-dialog';

import type { AccountDto, OccurrenceDto, OccurrencePageDto, RecurringPaymentDto } from '@mt/shared';

const apiGet = vi.fn();
vi.mock('~/lib/api-client', () => ({
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiSend: vi.fn(),
}));

afterEach(() => {
  apiGet.mockReset();
});

const rule = {
  id: 'r1',
  name: 'Rent',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'subscription',
  amount: '120',
  refAmount: '120',
  currencyCode: 'USD',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-31',
  endDate: null,
  nextDate: '2026-01-31',
  autoRecord: false,
  status: 'active',
  paymentCount: 0,
  variableAmount: false,
  occurrenceTotal: null,
} satisfies RecurringPaymentDto;
const account = { id: 'a1', name: 'Wallet', currencyCode: 'USD' } as AccountDto;

const due: OccurrenceDto = {
  day: '2026-01-31',
  status: 'next',
  payment: null,
  expected: { amount: '120', currencyCode: 'USD' },
};
const paid: OccurrenceDto = {
  day: '2026-01-31',
  status: 'paid',
  payment: { transactionId: 't1', accountId: 'a1', currencyCode: 'USD', amount: '120', time: '2026-01-31T12:00:00Z' },
  expected: null,
};

/** An answer the test hands out when it chooses. */
function deferred() {
  let resolve!: (page: OccurrencePageDto) => void;
  const promise = new Promise<OccurrencePageDto>((done) => (resolve = done));
  return { promise, resolve };
}

it('shows the answer of the load the list keeps, not one it dropped that answers later', async () => {
  // Development runs the list's mount effect twice, so two loads start and the first is dropped.
  const dropped = deferred();
  const kept = deferred();
  apiGet.mockReturnValueOnce(dropped.promise).mockReturnValueOnce(kept.promise);
  render(
    <StrictMode>
      <OccurrencesDialog
        rule={rule}
        accounts={[account]}
        recurringPayments={[rule]}
        onClose={() => {}}
        onChanged={() => {}}
      />
    </StrictMode>,
  );
  expect(apiGet).toHaveBeenCalledTimes(2);

  await act(async () => kept.resolve({ items: [due], nextBefore: null }));
  expect(await screen.findByRole('button', { name: 'More actions for occurrence 31 Jan 2026' })).toBeVisible();
  // The dropped load was read after the occurrence was paid elsewhere, and answers last.
  await act(async () => dropped.resolve({ items: [paid], nextBefore: null }));

  expect(screen.getByRole('button', { name: 'More actions for occurrence 31 Jan 2026' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Unmatch occurrence 31 Jan 2026' })).toBeNull();
});
