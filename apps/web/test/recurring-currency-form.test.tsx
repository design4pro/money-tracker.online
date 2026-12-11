import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecurringForm } from '~/components/recurring-form';

import type { AccountDto, RecurringPaymentDto } from '@mt/shared';

const accounts = [
  { id: 'a1', name: 'Card', currencyCode: 'PLN' },
  { id: 'a2', name: 'Wallet', currencyCode: 'EUR' },
] as AccountDto[];
const currencies = [
  { code: 'EUR', name: 'Euro' },
  { code: 'PLN', name: 'Polish Zloty' },
  { code: 'USD', name: 'US Dollar' },
];

const props = { accounts, currencies, categories: [], pending: false, error: null, onCancel: vi.fn() };
const currency = () => screen.getByRole('combobox', { name: 'Currency' });
const submit = (name = 'Add payment') => userEvent.click(screen.getByRole('button', { name }));

/** A 12 USD rule on the PLN account. */
const rule: RecurringPaymentDto = {
  id: 'r1',
  name: 'Streaming',
  accountId: 'a1',
  categoryId: null,
  type: 'expense',
  kind: 'subscription',
  amount: '12',
  refAmount: '48',
  currencyCode: 'USD',
  note: null,
  unit: 'month',
  interval: 1,
  startDate: '2026-01-01',
  endDate: null,
  nextDate: '2026-02-01',
  autoRecord: false,
  variableAmount: false,
  status: 'active',
  paymentCount: 0,
  occurrenceTotal: null,
};

describe('Currency in the recurring payment form', () => {
  it('offers the given currencies, starting with the selected account’s', async () => {
    render(<RecurringForm {...props} onSubmit={vi.fn()} />);

    expect(
      within(currency())
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['EUR - Euro', 'PLN - Polish Zloty', 'USD - US Dollar']);
    expect(currency()).toHaveValue('PLN');
    await userEvent.selectOptions(screen.getByLabelText('Pay from account'), 'a2');
    expect(currency()).toHaveValue('EUR');
  });

  it('keeps a chosen currency when the account changes, and sends it on create', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} initialValues={{ name: 'Streaming', amount: '12' }} onSubmit={onSubmit} />);
    await userEvent.selectOptions(currency(), 'USD');
    await userEvent.selectOptions(screen.getByLabelText('Pay from account'), 'a2');
    await submit();

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'a2', currencyCode: 'USD', amount: '12' }),
      expect.any(Function),
    );
  });

  it('sends the account’s currency when none was chosen', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} initialValues={{ name: 'Rent', amount: '800' }} onSubmit={onSubmit} />);
    await submit();

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ currencyCode: 'PLN' }), expect.any(Function));
  });

  it('goes back to the account’s currency when the form is reset', async () => {
    render(
      <RecurringForm
        {...props}
        initialValues={{ name: 'Streaming', amount: '12' }}
        onSubmit={(_body, reset) => reset()}
      />,
    );
    await userEvent.selectOptions(currency(), 'USD');
    await submit();

    expect(currency()).toHaveValue('PLN');
  });

  it('shows the rule’s currency when editing, and sends none while it is unchanged', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={rule} onSubmit={onSubmit} />);
    expect(currency()).toHaveValue('USD');
    await submit('Save payment');

    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ amount: '12' });
    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty('currencyCode');
  });

  it('sends a changed currency together with the amount', async () => {
    const onSubmit = vi.fn();
    render(<RecurringForm {...props} rule={rule} onSubmit={onSubmit} />);
    await userEvent.selectOptions(currency(), 'EUR');
    await submit('Save payment');

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ currencyCode: 'EUR', amount: '12' }),
      expect.any(Function),
    );
  });

  it('lists the rule’s currency even when it is not among the user’s', () => {
    render(<RecurringForm {...props} currencies={currencies.slice(0, 2)} rule={rule} onSubmit={vi.fn()} />);

    expect(currency()).toHaveValue('USD');
  });
});
