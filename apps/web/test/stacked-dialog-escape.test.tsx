import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FormDialog } from '~/components/form-dialog';
import { OccurrencesDialog } from '~/components/occurrences-dialog';
import { ConfirmDialog } from '~/components/row-actions';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

const apiGet = vi.fn();
vi.mock('~/lib/api-client', () => ({
  apiGet: (...args: unknown[]) => apiGet(...args),
  apiSend: vi.fn(),
}));

const rule = {
  id: 'r1',
  name: 'Rent',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  amount: '100.00',
  refAmount: '100.00',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-01',
  endDate: null,
  nextDate: '2026-12-01',
  autoRecord: false,
  status: 'active',
  paymentCount: 0,
  variableAmount: false,
  currencyCode: 'USD',
  occurrenceTotal: null,
  kind: 'subscription',
} satisfies RecurringPaymentDto;
const account = { id: 'a1', name: 'Main', currencyCode: 'USD' } as AccountDto;

/** Like the Transactions page: the edit dialog's "Unlink" button opens a confirmation that is its sibling. */
function Page() {
  const [editing, setEditing] = useState(true);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <FormDialog open={editing} onClose={() => setEditing(false)} title="Edit transfer">
        <button onClick={() => setConfirming(true)}>Unlink</button>
      </FormDialog>
      <ConfirmDialog
        open={confirming}
        title="Unlink this transfer?"
        confirmLabel="Unlink transfer"
        onConfirm={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

/** Waits for `done` without giving up the task, so React's renders scheduled as tasks cannot run in between. */
async function untilWithinTask(done: () => boolean) {
  for (let i = 0; i < 1000 && !done(); i++) await Promise.resolve();
  expect(done()).toBe(true);
}

/** The recurring payments page: the occurrences dialog is open while its rule is set. */
function RulePage() {
  const [open, setOpen] = useState<RecurringPaymentDto | null>(rule);
  return (
    <OccurrencesDialog
      rule={open}
      accounts={[account]}
      recurringPayments={[rule]}
      onClose={() => setOpen(null)}
      onChanged={() => {}}
    />
  );
}

function pressEscape() {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
}

describe('Escape on a dialog opened over another', () => {
  // The confirmation opens outside `act`, so React runs its follow-up renders on its own schedule, as in a browser,
  // and the test can press Escape between them.
  let actEnvironment: unknown;
  beforeEach(() => {
    actEnvironment = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  });
  afterEach(() => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', actEnvironment);
  });

  it('closes the confirmation, not the dialog under it, as soon as the confirmation holds focus', async () => {
    render(<Page />);
    const unlink = screen.getByRole('button', { name: 'Unlink' });
    unlink.focus();
    unlink.click();
    await untilWithinTask(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')?.textContent?.includes('Unlink this transfer?')),
    );

    pressEscape();

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Unlink this transfer?' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Edit transfer' })).toBeInTheDocument();
    await waitFor(() => expect(unlink).toHaveFocus());
  });

  it('closes the match picker, not the occurrences dialog under it, as soon as the picker holds focus', async () => {
    apiGet.mockImplementation(async (url: string) =>
      url.startsWith('/api/transactions')
        ? { items: [], nextCursor: null }
        : { items: [{ day: '2026-12-01', status: 'next', payment: null }], nextBefore: null },
    );
    // The menu opens with real pointer events inside `act`; only the pick that opens the picker runs outside it.
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    render(<RulePage />);
    await userEvent.click(await screen.findByRole('button', { name: /More actions for occurrence/ }));
    const match = await screen.findByRole('menuitem', { name: 'Match' });
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
    match.click();
    await untilWithinTask(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')?.textContent?.includes('Match a transaction')),
    );

    pressEscape();

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Match a transaction' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Occurrences of Rent' })).toBeInTheDocument();
  });

  it('keeps the occurrences dialog open when an Escape comes from a dialog outside its content', async () => {
    apiGet.mockImplementation(async () => ({ items: [], nextBefore: null }));
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    render(<RulePage />);
    await screen.findByText('Occurrences of Rent');
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    const button = document.createElement('button');
    other.appendChild(button);
    document.body.appendChild(other);

    await act(async () => {
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });

    expect(screen.getByText('Occurrences of Rent')).toBeInTheDocument();
    other.remove();
  });

  it('leaves a FormDialog open when a popover inside it takes the Escape', async () => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    render(
      <FormDialog open onClose={() => {}} title="Edit rule">
        <Popover>
          <PopoverTrigger>Pick a date</PopoverTrigger>
          <PopoverContent>
            <button>First day</button>
          </PopoverContent>
        </Popover>
      </FormDialog>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pick a date' }));
    const day = await screen.findByRole('button', { name: 'First day' });
    day.focus();

    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('button', { name: 'First day' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Edit rule' })).toBeInTheDocument();
  });
});
