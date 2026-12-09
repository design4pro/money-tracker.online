import { describe, expect, it } from 'vitest';
import { ApiError } from '~/lib/api-client';
import {
  automationRefusal,
  automationToForm,
  describeAutomation,
  emptyAutomationForm,
  formToBody,
  moveAutomation,
  newAction,
  newCondition,
  pausedMessage,
  setConditionField,
  validateAutomationForm,
  type ActionForm,
  type AutomationLookups,
  type ConditionForm,
} from '~/lib/transaction-automations';

import type {
  AccountDto,
  AutomationAction,
  AutomationConditions,
  CategoryDto,
  PayeeDto,
  TagDto,
  TransactionAutomationDto,
} from '@mt/shared';

const lookups: AutomationLookups = {
  categories: [{ id: 'car', name: 'Car', type: 'custom', parentId: null, archived: false } as CategoryDto],
  payees: [{ id: 'shop', name: 'Corner Shop' } as PayeeDto, { id: 'bakery', name: 'Bakery' } as PayeeDto],
  tags: [{ id: 'trip', name: 'Trip' } as TagDto, { id: 'work', name: 'Work' } as TagDto],
  accounts: [{ id: 'wallet', name: 'Wallet', currencyCode: 'USD' } as AccountDto],
};

const automation = (
  conditions: AutomationConditions,
  actions: AutomationAction[],
  patch: Partial<TransactionAutomationDto> = {},
): TransactionAutomationDto => ({
  id: 'a1',
  name: 'Fuel',
  isEnabled: true,
  position: 0,
  conditions,
  actions,
  matchCount: 0,
  lastMatchedAt: null,
  pausedReason: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...patch,
});

const rich: TransactionAutomationDto = automation(
  {
    match: 'any',
    items: [
      { field: 'note', operator: 'contains_any', value: ['fuel', 'gas station'] },
      { field: 'note', operator: 'is_empty', value: [] },
      { field: 'payee', operator: 'not_in', value: ['shop', 'bakery'] },
      { field: 'account', operator: 'in', value: ['wallet'] },
      {
        field: 'amount',
        operator: 'between',
        value: { min: '10.5', max: '50' },
        currency: { mode: 'specific', code: 'USD' },
      },
      { field: 'amount', operator: 'lte', value: { max: '0.001' }, currency: { mode: 'base' } },
      { field: 'transactionType', operator: 'equals', value: 'expense' },
      { field: 'dayOfMonth', operator: 'between', value: { min: 1, max: 5 } },
    ],
  },
  [
    { type: 'set_category', categoryId: 'car' },
    { type: 'add_tags', tagIds: ['trip', 'work'] },
    { type: 'set_payee', payeeId: 'shop' },
    { type: 'set_note', mode: 'append', value: 'auto' },
    { type: 'exclude_from_stats' },
  ],
);

describe('automationToForm and formToBody', () => {
  it('give back the stored body unchanged, with amount bounds still strings', () => {
    const body = formToBody(automationToForm(rich));
    expect(body).toEqual({ name: 'Fuel', conditions: rich.conditions, actions: rich.actions });
    const bounds = body.conditions.items.flatMap((item) => (item.field === 'amount' ? [item.value] : []));
    expect(bounds).toEqual([{ min: '10.5', max: '50' }, { max: '0.001' }]);
  });

  it('drops ids that the lookups no longer hold, so a deleted record is not left selected', () => {
    const stored = {
      name: 'Gone',
      conditions: {
        match: 'all' as const,
        items: [
          { field: 'payee' as const, operator: 'in' as const, value: ['p1', 'p-gone'] },
          { field: 'account' as const, operator: 'in' as const, value: ['a-gone'] },
        ],
      },
      actions: [
        { type: 'add_tags' as const, tagIds: ['t1', 't-gone'] },
        { type: 'set_payee' as const, payeeId: 'p-gone' },
      ],
    };
    const lookups = {
      categories: [],
      payees: [{ id: 'p1', name: 'Shop' }],
      tags: [{ id: 't1', name: 'Fuel' }],
      accounts: [],
    } as unknown as Parameters<typeof automationToForm>[1];
    const form = automationToForm(stored, lookups);
    expect(form.conditions.map((c) => c.ids)).toEqual([['p1'], []]);
    expect(form.actions.map((a) => [a.tagIds, a.payeeId])).toEqual([
      [['t1'], ''],
      [[], ''],
    ]);
  });

  it('reads keywords one per line, trimmed, without blank lines', () => {
    const form = emptyAutomationForm();
    form.conditions = [{ ...form.conditions[0]!, keywords: '  fuel \n\n gas station\n' }];
    expect(formToBody(form).conditions.items[0]).toMatchObject({ value: ['fuel', 'gas station'] });
  });

  it('sends only the bounds the operator reads, whatever was typed before', () => {
    const form = automationToForm(rich);
    const between = form.conditions[4]!;
    const gte = { ...between, operator: 'gte' as const };
    expect(formToBody({ ...form, conditions: [gte] }).conditions.items[0]).toMatchObject({ value: { min: '10.5' } });
    expect(formToBody({ ...form, conditions: [gte] }).conditions.items[0]).not.toHaveProperty('value.max');
  });
});

describe('validateAutomationForm', () => {
  const valid = () => {
    const form = emptyAutomationForm();
    form.name = '  Fuel ';
    form.conditions = [{ ...form.conditions[0]!, keywords: 'fuel' }];
    form.actions = [{ ...form.actions[0]!, categoryId: 'car' }];
    return form;
  };

  it('returns the body the API takes, with the name trimmed and amounts in canonical form', () => {
    const form = valid();
    form.conditions = [
      ...form.conditions,
      { ...setConditionField(form.conditions[0]!, 'amount'), operator: 'gte', min: ' 10.50 ' },
    ];
    const result = validateAutomationForm(form);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body.name).toBe('Fuel');
      expect(result.body.conditions.items[1]).toMatchObject({ value: { min: '10.5' } });
    }
  });

  it('names the name, never a body, when it is empty', () => {
    const form = { ...valid(), name: '   ' };
    const result = validateAutomationForm(form);
    expect(result).toMatchObject({ ok: false, errors: { name: 'Enter a name.' } });
    expect(result).not.toHaveProperty('body');
  });

  it.each([
    ['a note without keywords', { field: 'note', keywords: '' }, 'Enter at least one keyword.'],
    ['a payee condition without payees', { field: 'payee', ids: [] }, 'Pick at least one payee.'],
    ['an account condition without accounts', { field: 'account', ids: [] }, 'Pick at least one account.'],
    ['an amount left empty', { field: 'amount', operator: 'gte', min: '' }, 'Enter an amount.'],
    [
      'an amount that is no number',
      { field: 'amount', operator: 'gte', min: '12,50' },
      'Enter an amount like 25 or 12.50.',
    ],
    ['a negative amount', { field: 'amount', operator: 'gte', min: '-1' }, 'An amount cannot be negative.'],
    [
      'a lower amount above the upper',
      { field: 'amount', operator: 'between', min: '20', max: '10' },
      'The lower amount is above the upper one.',
    ],
    [
      'a missing specific currency',
      { field: 'amount', operator: 'gte', min: '1', currencyMode: 'specific' },
      'Pick a currency.',
    ],
    ['days left empty', { field: 'dayOfMonth', dayMin: '', dayMax: '' }, 'Enter days from 1 to 31.'],
    ['a day past 31', { field: 'dayOfMonth', dayMin: '1', dayMax: '32' }, 'Enter days from 1 to 31.'],
    [
      'days the wrong way round',
      { field: 'dayOfMonth', dayMin: '9', dayMax: '3' },
      'The first day is after the last day.',
    ],
  ] as const)('marks the condition row for %s', (_label, patch, message) => {
    const form = valid();
    const base = setConditionField(form.conditions[0]!, patch.field);
    form.conditions = [{ ...base, ...(patch as Partial<ConditionForm>) }];
    const result = validateAutomationForm(form);
    expect(result).toMatchObject({ ok: false, errors: { conditions: { 0: message } } });
  });

  it.each([
    ['a category not picked', { type: 'set_category', categoryId: '' }, 'Pick a category.'],
    ['no tags', { type: 'add_tags', tagIds: [] }, 'Pick at least one tag.'],
    ['a payee not picked', { type: 'set_payee', payeeId: '' }, 'Pick a payee.'],
    ['a note without text', { type: 'set_note', noteValue: '  ' }, 'Enter the note text.'],
    ['a note over 200 characters', { type: 'set_note', noteValue: 'x'.repeat(201) }, 'Use at most 200 characters.'],
  ] as const)('marks the action row for %s', (_label, patch, message) => {
    const form = valid();
    form.actions = [{ ...newAction(patch.type), ...(patch as Partial<ActionForm>) }];
    expect(validateAutomationForm(form)).toMatchObject({ ok: false, errors: { actions: { 0: message } } });
  });

  it('refuses a form with no conditions or actions, and a transaction type twice', () => {
    expect(validateAutomationForm({ ...valid(), conditions: [] })).toMatchObject({
      ok: false,
      errors: { conditionsMessage: 'Add at least one condition.' },
    });
    expect(validateAutomationForm({ ...valid(), actions: [] })).toMatchObject({
      ok: false,
      errors: { actionsMessage: 'Add at least one action.' },
    });
    const type = setConditionField(valid().conditions[0]!, 'transactionType');
    expect(validateAutomationForm({ ...valid(), conditions: [type, type] })).toMatchObject({
      ok: false,
      errors: { conditionsMessage: 'Match the transaction type only once.' },
    });
  });
});

describe('adding rows', () => {
  it('offers each action type once and each condition field fresh', () => {
    expect(newAction('exclude_from_stats')).toMatchObject({ type: 'exclude_from_stats' });
    const form = emptyAutomationForm();
    expect(newCondition('dayOfMonth')).toMatchObject({ field: 'dayOfMonth', operator: 'between', dayMin: '' });
    expect(setConditionField(form.conditions[0]!, 'payee')).toMatchObject({ field: 'payee', operator: 'in', ids: [] });
    expect(setConditionField(form.conditions[0]!, 'amount')).toMatchObject({ field: 'amount', operator: 'gte' });
  });
});

describe('describeAutomation', () => {
  it('reads a rule as a sentence', () => {
    expect(
      describeAutomation(
        automation({ match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['fuel'] }] }, [
          { type: 'set_category', categoryId: 'car' },
        ]),
        lookups,
      ),
    ).toBe('Note contains "fuel" → Category: Car');
  });

  it('joins conditions by the match mode and lists every action', () => {
    expect(describeAutomation(rich, lookups)).toBe(
      [
        'Note contains "fuel" or "gas station"',
        'Note is empty',
        'Payee is none of Corner Shop, Bakery',
        'Account is Wallet',
        'Amount between 10.5 and 50 USD',
        'Amount at most 0.001 in the base currency',
        'Type is expense',
        'Day of month 1 to 5',
      ].join(' or ') +
        ' → Category: Car; Tags: Trip, Work; Payee: Corner Shop; Note: append "auto"; Exclude from statistics',
    );
  });

  it('says "all of" with and, and names a deleted record', () => {
    const text = describeAutomation(
      automation(
        {
          match: 'all',
          items: [
            { field: 'transactionType', operator: 'equals', value: 'income' },
            { field: 'payee', operator: 'in', value: ['gone'] },
          ],
        },
        [{ type: 'set_category', categoryId: 'gone' }],
      ),
      lookups,
    );
    expect(text).toBe('Type is income and Payee is (deleted) → Category: (deleted)');
  });
});

describe('automationRefusal', () => {
  it('words the limit and a stale list', () => {
    expect(automationRefusal(new ApiError('x', 422, 'automation_limit'))).toEqual({
      message: 'You have 100 automations, the most there can be. Delete one to add another.',
    });
    expect(automationRefusal(new ApiError('x', 409, 'reorder_stale'))).toEqual({
      message: 'The list changed elsewhere. It is up to date now; try again.',
    });
  });

  it('points a stale reference at its row', () => {
    expect(
      automationRefusal(
        new ApiError('x', 422, 'stale_reference', { error: 'stale_reference', path: 'conditions.items[2]' }),
      ),
    ).toEqual({
      message: 'Something this row names was deleted. Pick it again.',
      row: { kind: 'condition', index: 2 },
    });
    expect(
      automationRefusal(new ApiError('x', 422, 'stale_reference', { error: 'stale_reference', path: 'actions[0]' })),
    ).toMatchObject({ row: { kind: 'action', index: 0 } });
    expect(automationRefusal(new ApiError('x', 422, 'stale_reference'))).toEqual({
      message: 'Something this automation names was deleted. Edit it to pick another.',
    });
  });

  it('falls back to the error text', () => {
    expect(automationRefusal(new Error('Boom'))).toEqual({ message: 'Boom' });
    expect(automationRefusal('x')).toEqual({ message: 'Something went wrong. Try again.' });
  });
});

describe('pausedMessage', () => {
  it('names what was deleted', () => {
    const reason = (refType: 'category' | 'tag' | 'payee' | 'account') => ({
      kind: 'missing_reference' as const,
      refType,
      refId: 'x',
      label: 'Car',
      at: '2026-12-02T00:00:00.000Z',
    });
    expect(pausedMessage(reason('category'))).toBe('Its category was deleted. Edit it to pick another.');
    expect(pausedMessage(reason('tag'))).toBe('Its tag was deleted. Edit it to pick another.');
    expect(pausedMessage(reason('payee'))).toBe('Its payee was deleted. Edit it to pick another.');
    expect(pausedMessage(reason('account'))).toBe('Its account was deleted. Edit it to pick another.');
  });
});

describe('moveAutomation', () => {
  it('swaps with the neighbour and stops at the ends', () => {
    expect(moveAutomation(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveAutomation(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(moveAutomation(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(moveAutomation(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
});
