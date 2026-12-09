import { describe, expect, it } from 'vitest';
import { formToTemplateBody, readTransactionForm, templateToFormValues } from '~/lib/transaction-templates';

import type { AccountDto, CategoryDto, PayeeDto, TagDto, TransactionTemplateDto } from '@mt/shared';

const account = (id: string) => ({ id, name: id, currencyCode: 'USD' }) as AccountDto;
const category = (id: string, archived = false) => ({ id, name: id, type: 'custom', archived }) as CategoryDto;
const choices = {
  accounts: [account('wallet'), account('bank')],
  categories: [category('food'), category('old', true)],
  payees: [{ id: 'shop', name: 'Shop' } as PayeeDto],
  tags: [{ id: 'trip', name: 'Trip' } as TagDto, { id: 'work', name: 'Work' } as TagDto],
};
const base = { accountId: 'wallet', date: '2026-12-09' };
const template = (patch: Partial<TransactionTemplateDto> = {}): TransactionTemplateDto => ({
  id: 't1',
  name: 'Coffee run',
  type: 'income',
  accountId: 'bank',
  amount: '3.5',
  categoryId: 'food',
  payeeId: 'shop',
  note: 'Flat white',
  tagIds: ['trip', 'work'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...patch,
});

describe('templateToFormValues', () => {
  it('fills every field and keeps the date given', () => {
    expect(templateToFormValues(template(), choices, base)).toEqual({
      accountId: 'bank',
      type: 'income',
      amount: '3.5',
      date: '2026-12-09',
      categoryId: 'food',
      payeeId: 'shop',
      note: 'Flat white',
      tagIds: ['trip', 'work'],
    });
  });

  it('leaves empty what the form does not offer', () => {
    const values = templateToFormValues(
      template({ categoryId: 'old', payeeId: 'gone', tagIds: ['trip', 'deleted'] }),
      choices,
      base,
    );
    expect(values).toMatchObject({ categoryId: null, payeeId: null, tagIds: ['trip'] });
    expect(templateToFormValues(template({ categoryId: 'missing' }), choices, base).categoryId).toBeNull();
  });

  it('keeps the form account and leaves the amount empty when the account is not offered', () => {
    expect(templateToFormValues(template({ accountId: 'closed' }), choices, base)).toMatchObject({
      accountId: 'wallet',
      amount: '',
    });
    expect(templateToFormValues(template({ accountId: null, amount: null }), choices, base)).toMatchObject({
      accountId: 'wallet',
      amount: '',
    });
  });

  it('leaves the amount empty for a template without one', () => {
    expect(templateToFormValues(template({ amount: null }), choices, base).amount).toBe('');
  });
});

describe('formToTemplateBody', () => {
  it('keeps the amount as typed, trimmed', () => {
    const values = {
      ...base,
      type: 'expense' as const,
      amount: ' 0.300000000000000001 ',
      categoryId: 'food',
      payeeId: null,
      note: 'x',
      tagIds: ['trip'],
    };
    expect(formToTemplateBody(values)).toEqual({
      type: 'expense',
      accountId: 'wallet',
      amount: '0.300000000000000001',
      categoryId: 'food',
      payeeId: null,
      note: 'x',
      tagIds: ['trip'],
    });
  });

  it('sends null for empty fields', () => {
    const body = formToTemplateBody({
      ...base,
      type: 'expense',
      amount: '  ',
      categoryId: null,
      payeeId: null,
      note: null,
      tagIds: [],
    });
    expect(body).toMatchObject({ amount: null, categoryId: null, payeeId: null, note: null, tagIds: [] });
  });
});

describe('readTransactionForm', () => {
  it('reads the fields of the form', () => {
    const data = new FormData();
    data.set('accountId', 'bank');
    data.set('type', 'income');
    data.set('amount', ' 12.50 ');
    data.set('date', '2026-12-01');
    data.set('categoryId', '');
    data.set('note', '  hi ');
    data.append('tagId', 'a');
    data.append('tagId', 'b');
    expect(readTransactionForm(data)).toEqual({
      accountId: 'bank',
      type: 'income',
      amount: '12.50',
      date: '2026-12-01',
      categoryId: null,
      payeeId: null,
      note: 'hi',
      tagIds: ['a', 'b'],
    });
  });
});
