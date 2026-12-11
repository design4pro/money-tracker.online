import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringWidget } from '~/components/dashboard/recurring-widget';
import { RecurringForm } from '~/components/recurring-form';
import { RecurringPanel } from '~/components/recurring-panel';
import { addDays } from '~/lib/upcoming';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

import { renderPage } from './render-page';

const account = { id: 'a1', name: 'Wallet', currencyCode: 'USD' } as AccountDto;

const power: RecurringPaymentDto = {
  id: 'r1',
  name: 'Power',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'bill',
  amount: '40',
  refAmount: '40',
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

const formProps = { accounts: [account], categories: [], pending: false, error: null, onCancel: vi.fn() };
const varies = () => screen.getByRole('checkbox', { name: 'Amount varies' });
const automatic = () => screen.getByRole('checkbox', { name: 'Record automatically when due' });

describe('Amount varies in the recurring payment form', () => {
  it('is offered for a bill and an installment, not for a subscription', async () => {
    render(<RecurringForm {...formProps} onSubmit={vi.fn()} />);
    expect(screen.queryByRole('checkbox', { name: 'Amount varies' })).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'bill');
    expect(varies()).not.toBeChecked();
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'installment');
    expect(varies()).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'subscription');
    expect(screen.queryByRole('checkbox', { name: 'Amount varies' })).not.toBeInTheDocument();
  });

  it('sends variableAmount and calls the amount an estimate while it is on', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...formProps} initialValues={{ kind: 'bill', name: 'Power' }} onSubmit={onSubmit} />);
    await userEvent.click(varies());
    await userEvent.type(screen.getByLabelText('Estimated amount'), '40');
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '40', variableAmount: true, autoRecord: false }),
      expect.any(Function),
    );
  });

  it('sends false once the kind is a subscription, and the amount is no longer an estimate', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...formProps} rule={power} onSubmit={onSubmit} />);
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'subscription');
    expect(screen.getByLabelText('Payment amount')).toHaveValue('40');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ variableAmount: false }), expect.any(Function));
  });

  it('shows the stored value when editing', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...formProps} rule={power} onSubmit={onSubmit} />);
    expect(varies()).toBeChecked();
    expect(screen.getByLabelText('Estimated amount')).toHaveValue('40');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ variableAmount: true }), expect.any(Function));
  });

  it('cannot be combined with auto-record, whichever is chosen first', async () => {
    render(<RecurringForm {...formProps} initialValues={{ kind: 'bill' }} onSubmit={vi.fn()} />);
    await userEvent.click(varies());
    expect(automatic()).toBeDisabled();
    await userEvent.click(varies());
    await userEvent.click(automatic());
    expect(varies()).toBeDisabled();
  });

  it('does not come back ticked next to auto-record after a turn as a subscription', async () => {
    render(<RecurringForm {...formProps} initialValues={{ kind: 'bill' }} onSubmit={vi.fn()} />);
    await userEvent.click(varies());
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'subscription');
    await userEvent.click(automatic());
    expect(automatic()).not.toHaveAttribute('aria-describedby');
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'bill');

    expect(automatic()).toBeChecked();
    expect(varies()).not.toBeChecked();
    expect(varies()).toBeDisabled();
    expect(varies()).toHaveAccessibleDescription('A varying amount cannot be recorded automatically.');
  });

  it('shows the API’s refusal of the pair under the form', () => {
    const error = 'a variable amount cannot be recorded automatically: turn off autoRecord or variableAmount';
    render(<RecurringForm {...formProps} rule={power} error={error} onSubmit={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(error);
  });
});

/** Answers the API: the occurrences of a rule, and `answer` for a POST. Returns the POSTs that were sent. */
function stubApi(answer: { status?: number; body: unknown } = { body: { recorded: 1 } }) {
  const posts: { path: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/recurring/candidates') return Response.json([]);
    if (init?.method !== 'POST') {
      const next = { day: '2026-02-01', status: 'next', payment: null };
      return Response.json({ items: [{ ...next, expected: { amount: '40', currencyCode: 'USD' } }], nextBefore: null });
    }
    posts.push({ path, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) });
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  return posts;
}

function renderPanel(rule: RecurringPaymentDto, onChanged = vi.fn()) {
  render(<RecurringPanel rules={[rule]} accounts={[account]} categories={[]} onChanged={onChanged} />);
  return onChanged;
}

const recordButton = () => screen.getByRole('button', { name: 'Record recurring payment Power' });
const recordDialog = () => screen.getByRole('dialog', { name: 'Record Power' });
const amountField = () => within(recordDialog()).getByRole('textbox', { name: 'Amount (USD)' });

describe('Record on a variable rule', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a dialog with the estimate, and records the amount typed over it, by keyboard', async () => {
    const posts = stubApi();
    const onChanged = renderPanel(power);
    recordButton().focus();
    await userEvent.keyboard('{Enter}');

    expect(recordDialog()).toHaveAccessibleDescription('Enter the amount paid for 1 Feb 2026.');
    expect(amountField()).toHaveValue('40.00');
    expect(amountField()).toHaveFocus();
    expect(posts).toEqual([]);

    await userEvent.clear(amountField());
    await userEvent.keyboard('55.20{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The day the dialog names is the one recorded, even if the rule has moved on since it opened.
    expect(posts).toEqual([{ path: '/api/recurring/r1/occurrences/2026-02-01/record', body: { amount: '55.20' } }]);
    expect(onChanged).toHaveBeenCalled();
    await waitFor(() => expect(recordButton()).toHaveFocus());
  });

  it('records nothing when closed with Escape, and gives focus back', async () => {
    const posts = stubApi();
    renderPanel(power);
    await userEvent.click(recordButton());
    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(recordButton()).toHaveFocus());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it('shows a refusal in the dialog, which stays open', async () => {
    stubApi({ status: 422, body: { error: 'ValidationError', message: 'amount has too many decimals' } });
    renderPanel(power);
    await userEvent.click(recordButton());
    await userEvent.click(within(recordDialog()).getByRole('button', { name: 'Record payment' }));

    expect(await within(recordDialog()).findByRole('alert')).toHaveTextContent('amount has too many decimals');
  });

  it('says so when the payment was already recorded, and cannot be sent again', async () => {
    stubApi({ status: 409, body: { error: 'ConflictError', message: 'this occurrence already has a payment' } });
    const onChanged = renderPanel(power);
    await userEvent.click(recordButton());
    await userEvent.click(within(recordDialog()).getByRole('button', { name: 'Record payment' }));

    expect(await within(recordDialog()).findByRole('alert')).toHaveTextContent(
      'This payment was already recorded, so nothing was added.',
    );
    expect(within(recordDialog()).getByRole('button', { name: 'Record payment' })).toBeDisabled();
    expect(onChanged).toHaveBeenCalled();
  });

  it('asks for the amount from the Occurrences dialog too, then focuses the paid row', async () => {
    const occurrence = {
      day: '2026-02-01',
      status: 'paid',
      payment: {
        transactionId: 't1',
        accountId: 'a1',
        time: '2026-02-01T12:00:00Z',
        amount: '55',
        currencyCode: 'USD',
      },
    };
    const posts = stubApi({ body: { occurrence, recurringPayment: { ...power, nextDate: '2026-03-01' } } });
    renderPanel(power);
    await userEvent.click(screen.getByRole('button', { name: 'More actions for recurring payment Power' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Occurrences' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Record occurrence 1 Feb 2026' }));

    expect(amountField()).toHaveValue('40.00');
    await userEvent.clear(amountField());
    await userEvent.type(amountField(), '55{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Record Power' })).not.toBeInTheDocument());
    expect(posts).toEqual([{ path: '/api/recurring/r1/occurrences/2026-02-01/record', body: { amount: '55' } }]);
    const rows = within(screen.getByRole('table', { name: 'Occurrences of Power' }));
    await waitFor(() => expect(rows.getByRole('row', { name: /1 Feb 2026.*Paid/ })).toHaveFocus());
  });
});

describe('Record on a fixed rule', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('records in one click, with no dialog', async () => {
    const posts = stubApi();
    renderPanel({ ...power, variableAmount: false });
    await userEvent.click(recordButton());

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(posts).toEqual([{ path: '/api/recurring/r1/record', body: undefined }]));
  });
});

describe('the Estimated label', () => {
  const today = new Date().toISOString().slice(0, 10);
  const soon = { ...power, nextDate: addDays(today, 5), startDate: addDays(today, 5) };
  const rent = { ...soon, id: 'r2', name: 'Rent', amount: '800', refAmount: '800', variableAmount: false };

  it('marks a variable rule’s amount in the Upcoming table, and no other', () => {
    render(<RecurringPanel rules={[soon, rent]} accounts={[account]} categories={[]} onChanged={vi.fn()} />);
    const table = within(screen.getByRole('table', { name: 'Upcoming recurring payments' }));

    expect(table.getByRole('row', { name: /Power.*Estimated/ })).toBeInTheDocument();
    expect(table.getByRole('cell', { name: /40\.00.*Estimated/ })).toHaveTextContent('Estimated');
    expect(table.getByRole('row', { name: /Rent/ })).not.toHaveTextContent('Estimated');
  });

  it('marks it in the dashboard widget, whose total includes it', async () => {
    await renderPage(
      <div data-testid="page">
        <RecurringWidget rules={[soon, rent]} accounts={[account]} loadedOn={today} currency="USD" />
      </div>,
    );
    const table = within(screen.getByRole('table', { name: 'Recurring payments in the next 30 days' }));

    expect(table.getByRole('row', { name: /Power.*Estimated/ })).toBeInTheDocument();
    expect(table.getByRole('cell', { name: /40\.00.*Estimated/ })).toHaveTextContent('Estimated');
    expect(table.getByRole('row', { name: /Rent/ })).not.toHaveTextContent('Estimated');
    expect(screen.getByText('Going out in the next 30 days').nextElementSibling).toHaveTextContent('840.00');
  });
});
