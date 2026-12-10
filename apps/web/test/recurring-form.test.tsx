import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecurringForm } from '~/components/recurring-form';

import type { AccountDto, CategoryDto, RecurringPaymentDto } from '@mt/shared';

const accounts = [
  { id: 'a1', name: 'Wallet', currencyCode: 'USD' },
  { id: 'a2', name: 'Card', currencyCode: 'EUR' },
] as AccountDto[];
const categories = [
  { id: 'c1', name: 'Fun', color: '#ff0000', type: 'custom', archived: false, parentId: null },
] as CategoryDto[];

const props = { accounts, categories, pending: false, error: null, onCancel: vi.fn() };

describe('RecurringForm with initial values for a new rule', () => {
  const initialValues = {
    name: 'Netflix',
    amount: '12.99',
    currencyCode: 'EUR',
    accountId: 'a2',
    categoryId: 'c1',
    type: 'income' as const,
    kind: 'bill' as const,
    unit: 'week' as const,
    interval: 4,
    startDate: '2026-03-05',
    endDate: '2026-12-31',
    autoRecord: true,
    variableAmount: false,
  };

  it('shows them in the fields and submits them as shown', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} initialValues={initialValues} onSubmit={onSubmit} />);
    expect(screen.getByRole('heading', { name: 'Add recurring payment' })).toBeInTheDocument();
    expect(screen.getByLabelText('Payment name')).toHaveValue('Netflix');
    expect(screen.getByLabelText('Payment amount')).toHaveValue('12.99');
    expect(screen.getByLabelText('Pay from account')).toHaveValue('a2');
    expect(screen.getByLabelText('Payment type')).toHaveValue('income');
    expect(screen.getByLabelText('Kind')).toHaveValue('bill');
    expect(screen.getByLabelText('Repeat every')).toHaveValue(4);
    expect(screen.getByLabelText('Repeat unit')).toHaveValue('week');
    expect(screen.getByLabelText('First payment date')).toHaveValue('2026-03-05');
    expect(screen.getByLabelText('Last payment date')).toHaveValue('2026-12-31');
    expect(screen.getByLabelText('Payment category')).toHaveValue('c1');
    expect(screen.getByLabelText('Record automatically when due')).toBeChecked();

    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(onSubmit).toHaveBeenCalledWith(initialValues, expect.any(Function));
  });

  it('lets the user change a prefilled value and keeps the others', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} initialValues={{ name: 'Netflix', amount: '12.99' }} onSubmit={onSubmit} />);
    await userEvent.clear(screen.getByLabelText('Payment amount'));
    await userEvent.type(screen.getByLabelText('Payment amount'), '15.49');
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Netflix', amount: '15.49', accountId: 'a1', unit: 'month', interval: 1 }),
      expect.any(Function),
    );
  });
});

describe('RecurringForm request bodies', () => {
  const rule: RecurringPaymentDto = {
    id: 'r1',
    name: 'Rent',
    accountId: 'a2',
    categoryId: null,
    type: 'expense',
    kind: 'bill',
    amount: '800',
    refAmount: '800',
    note: null,
    unit: 'month',
    interval: 1,
    startDate: '2026-01-01',
    endDate: null,
    nextDate: '2026-02-01',
    autoRecord: false,
    status: 'active',
    paymentCount: 0,
    variableAmount: false,
    currencyCode: 'USD',
    occurrenceTotal: null,
  };

  it('creates with every field, text trimmed, an empty category and end date as null', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText('Payment name'), '  Gym ');
    await userEvent.type(screen.getByLabelText('Payment amount'), ' 29.99 ');
    await userEvent.clear(screen.getByLabelText('First payment date'));
    await userEvent.type(screen.getByLabelText('First payment date'), '2026-04-01');
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(onSubmit.mock.calls[0]![0]).toStrictEqual({
      name: 'Gym',
      amount: '29.99',
      currencyCode: 'USD',
      variableAmount: false,
      endDate: null,
      autoRecord: false,
      accountId: 'a1',
      categoryId: null,
      type: 'expense',
      kind: 'subscription',
      unit: 'month',
      interval: 1,
      startDate: '2026-04-01',
    });
  });

  it('offers the three kinds, Subscription first, and sends the chosen one', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} onSubmit={onSubmit} />);
    const kind = screen.getByLabelText('Kind');
    expect(kind).toHaveValue('subscription');
    expect(
      within(kind)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Subscription', 'Bill', 'Installment']);
    await userEvent.type(screen.getByLabelText('Payment name'), 'Laptop');
    await userEvent.type(screen.getByLabelText('Payment amount'), '100');
    await userEvent.selectOptions(kind, 'Installment');
    await userEvent.type(screen.getByLabelText('Number of payments'), '6');
    await userEvent.click(screen.getByRole('button', { name: 'Add payment' }));
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ kind: 'installment' });
  });

  it('shows the stored kind when editing and sends a changed one', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={rule} onSubmit={onSubmit} />);
    expect(screen.getByLabelText('Kind')).toHaveValue('bill');
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'Subscription');
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ kind: 'subscription' });
  });

  it('patches only the name, kind, amount and whether it varies, end date and automation, with the name field focused', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={rule} onSubmit={onSubmit} />);
    expect(screen.getByRole('heading', { name: 'Edit recurring payment Rent' })).toBeInTheDocument();
    expect(screen.getByLabelText('Payment name')).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Last payment date'), '2026-12-01');
    await userEvent.click(screen.getByLabelText('Record automatically when due'));
    await userEvent.click(screen.getByRole('button', { name: 'Save payment' }));
    expect(onSubmit.mock.calls[0]![0]).toStrictEqual({
      name: 'Rent',
      kind: 'bill',
      amount: '800',
      variableAmount: false,
      endDate: '2026-12-01',
      autoRecord: true,
    });
  });

  it('shows the error it is given and cancels an edit', async () => {
    const onCancel = vi.fn();
    render(<RecurringForm {...props} rule={rule} error="unknown account" onSubmit={vi.fn()} onCancel={onCancel} />);
    expect(screen.getByRole('alert')).toHaveTextContent('unknown account');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('RecurringForm for an installment', () => {
  const rule: RecurringPaymentDto = {
    id: 'r1',
    name: 'Laptop',
    accountId: 'a1',
    categoryId: null,
    type: 'expense',
    kind: 'installment',
    amount: '100',
    refAmount: '100',
    note: null,
    unit: 'month',
    interval: 1,
    startDate: '2026-01-31',
    endDate: '2026-12-31',
    nextDate: '2026-04-30',
    autoRecord: false,
    status: 'active',
    paymentCount: 3,
    variableAmount: false,
    currencyCode: 'USD',
    occurrenceTotal: 12,
  };

  const fillNew = async (start: string) => {
    await userEvent.type(screen.getByLabelText('Payment name'), 'Laptop');
    await userEvent.type(screen.getByLabelText('Payment amount'), '100');
    await userEvent.clear(screen.getByLabelText('First payment date'));
    await userEvent.type(screen.getByLabelText('First payment date'), start);
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'Installment');
  };
  const save = () => userEvent.click(screen.getByRole('button', { name: /^(Add|Save) payment$/ }));

  it('asks for the number of payments instead of the last date, only while the kind is Installment', async () => {
    render(<RecurringForm {...props} onSubmit={vi.fn()} />);
    expect(screen.queryByLabelText('Number of payments')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'Installment');
    expect(screen.getByLabelText('Number of payments')).toBeRequired();
    expect(screen.getByLabelText('Number of payments')).toHaveAttribute('min', '1');
    expect(screen.queryByLabelText('Last payment date')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'Bill');
    expect(screen.getByLabelText('Last payment date')).toBeInTheDocument();
    expect(screen.queryByLabelText('Number of payments')).not.toBeInTheDocument();
  });

  it.each([
    ['2026-01-31', '12', '2026-12-31'],
    ['2026-03-31', '12', '2027-02-28'],
    ['2026-01-31', '1', '2026-01-31'],
  ])('sends the day of the last payment: from %s, %s monthly payments end on %s', async (start, count, end) => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} onSubmit={onSubmit} />);
    await fillNew(start);
    await userEvent.type(screen.getByLabelText('Number of payments'), count);
    await save();
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ kind: 'installment', endDate: end });
    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty('payments');
  });

  it('shows the stored number when editing, with the paid count as the minimum', () => {
    render(<RecurringForm {...props} rule={rule} onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('Number of payments')).toHaveValue(12);
    expect(screen.getByLabelText('Number of payments')).toHaveAttribute('min', '3');
  });

  it('turns a changed number into the new end date', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={rule} onSubmit={onSubmit} />);
    await userEvent.clear(screen.getByLabelText('Number of payments'));
    await userEvent.type(screen.getByLabelText('Number of payments'), '14');
    await save();
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ endDate: '2027-02-28' });
  });

  it('keeps the stored end date, even between two payments, while the number is unchanged', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={{ ...rule, endDate: '2027-01-15' }} onSubmit={onSubmit} />);
    await save();
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ endDate: '2027-01-15' });
  });

  it('does not send fewer payments than are paid', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={rule} onSubmit={onSubmit} />);
    await userEvent.clear(screen.getByLabelText('Number of payments'));
    await userEvent.type(screen.getByLabelText('Number of payments'), '2');
    await save();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('says so when the last payment would fall past the year 9999', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} onSubmit={onSubmit} />);
    await fillNew('2026-01-31');
    await userEvent.type(screen.getByLabelText('Number of payments'), '10000000');
    await save();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Number of payments')).toHaveAccessibleDescription(
      'Too many payments for this schedule.',
    );
    expect(screen.getByLabelText('Number of payments')).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Number of payments'), '{Backspace}');
    expect(screen.getByLabelText('Number of payments')).not.toHaveAccessibleDescription();
  });

  it.each([
    ['endDate: an installment needs an end date', 'an installment needs an end date'],
    ['an installment needs an end date', 'an installment needs an end date'],
    [
      '1 occurrence after this date has a payment; unmatch it first',
      '1 payment is recorded after the last of these. Enter a higher number, or unmatch it first.',
    ],
    [
      '2 occurrences after this date have payments; unmatch them first',
      '2 payments are recorded after the last of these. Enter a higher number, or unmatch them first.',
    ],
  ])('shows the refusal "%s" next to the number', (error, shown) => {
    render(<RecurringForm {...props} rule={rule} error={error} onSubmit={vi.fn()} />);
    const field = screen.getByLabelText('Number of payments');
    expect(field).toHaveAccessibleDescription(shown);
    expect(field).toBeInvalid();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('saves a rule with more payments linked to it than its end date allows for', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={{ ...rule, paymentCount: 13 }} onSubmit={onSubmit} />);
    expect(screen.getByLabelText('Number of payments')).toHaveAttribute('min', '12');
    await save();
    expect(onSubmit).toHaveBeenCalled();
  });

  it('shows an error about something else under the form', () => {
    render(<RecurringForm {...props} rule={rule} error="unknown account" onSubmit={vi.fn()} />);
    expect(screen.getByLabelText('Number of payments')).not.toHaveAccessibleDescription();
    expect(screen.getByRole('alert')).toHaveTextContent('unknown account');
  });

  it('goes back to the last date field when the form resets after adding', async () => {
    render(<RecurringForm {...props} onSubmit={(_body, reset) => reset()} />);
    await fillNew('2026-01-31');
    await userEvent.type(screen.getByLabelText('Number of payments'), '12');
    await act(async () => save());
    expect(screen.getByLabelText('Kind')).toHaveValue('subscription');
    expect(screen.getByLabelText('Last payment date')).toBeInTheDocument();
  });
});
