import { render, screen, within } from '@testing-library/react';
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
    accountId: 'a2',
    categoryId: 'c1',
    type: 'income' as const,
    kind: 'bill' as const,
    unit: 'week' as const,
    interval: 4,
    startDate: '2026-03-05',
    endDate: '2026-12-31',
    autoRecord: true,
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

  it('patches only the name, kind, amount, end date and automation, with the name field focused', async () => {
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
