import { describe, expect, it } from 'vitest';

import {
  AUTOMATION_LIMITS,
  automationActionsSchema,
  automationConditionsSchema,
  createAutomationBody,
  reorderAutomationsBody,
  updateAutomationBody,
} from '../src/automations';

const note = (operator: string, value: string[]) => ({ field: 'note', operator, value });
const conditions = (...items: unknown[]) => ({ match: 'all', items });
const amount = (operator: string, value: Record<string, string>, currency: unknown = { mode: 'transaction' }) => ({
  field: 'amount',
  operator,
  value,
  currency,
});
const okConditions = (input: unknown) => automationConditionsSchema.safeParse(input).success;
const okActions = (input: unknown) => automationActionsSchema.safeParse(input).success;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);

describe('conditions', () => {
  it('accepts every text operator, trimming keywords and requiring none for is_empty', () => {
    for (const op of ['contains_any', 'not_contains_any', 'starts_with_any', 'ends_with_any', 'equals_any']) {
      const parsed = automationConditionsSchema.parse(conditions(note(op, ['  fuel  ', 'gas'])));
      expect(parsed.items[0]).toMatchObject({ value: ['fuel', 'gas'] });
    }
    expect(okConditions(conditions(note('is_empty', [])))).toBe(true);
  });

  it('refuses keywords that are empty after trimming, too many or too long, and keywords on is_empty', () => {
    expect(okConditions(conditions(note('contains_any', [])))).toBe(false);
    expect(okConditions(conditions(note('contains_any', ['   '])))).toBe(false);
    expect(okConditions(conditions(note('contains_any', Array(20).fill('a'))))).toBe(true);
    expect(okConditions(conditions(note('contains_any', Array(21).fill('a'))))).toBe(false);
    expect(okConditions(conditions(note('contains_any', ['a'.repeat(64)])))).toBe(true);
    expect(okConditions(conditions(note('contains_any', ['a'.repeat(65)])))).toBe(false);
    expect(okConditions(conditions(note('is_empty', ['x'])))).toBe(false);
    expect(okConditions(conditions(note('matches', ['x'])))).toBe(false);
  });

  it('takes 1 to 20 ids for payee and account, with in and not_in', () => {
    for (const field of ['payee', 'account']) {
      expect(okConditions(conditions({ field, operator: 'in', value: ids(1) }))).toBe(true);
      expect(okConditions(conditions({ field, operator: 'not_in', value: ids(20) }))).toBe(true);
      expect(okConditions(conditions({ field, operator: 'in', value: [] }))).toBe(false);
      expect(okConditions(conditions({ field, operator: 'in', value: ids(21) }))).toBe(false);
      expect(okConditions(conditions({ field, operator: 'equals', value: ids(1) }))).toBe(false);
    }
  });

  it('needs the bounds an amount operator reads, as decimal strings', () => {
    expect(okConditions(conditions(amount('gte', { min: '10' })))).toBe(true);
    expect(okConditions(conditions(amount('lte', { max: '10.005' })))).toBe(true);
    expect(okConditions(conditions(amount('equals', { min: '0' })))).toBe(true);
    expect(okConditions(conditions(amount('between', { min: '1', max: '1' })))).toBe(true);
    expect(okConditions(conditions(amount('between', { min: '1', max: '5' })))).toBe(true);
    expect(okConditions(conditions(amount('gte', {})))).toBe(false);
    expect(okConditions(conditions(amount('lte', { min: '1' })))).toBe(false);
    expect(okConditions(conditions(amount('between', { min: '1' })))).toBe(false);
    expect(okConditions(conditions(amount('between', { min: '5', max: '1' })))).toBe(false);
    // A bound that the operator does not read is refused rather than stored and ignored.
    expect(okConditions(conditions(amount('gte', { min: '1', max: '2' })))).toBe(false);
    expect(okConditions(conditions(amount('gte', { min: 10 as unknown as string })))).toBe(false);
  });

  it('keeps the bounds exact: 18 fraction digits are fine, 19 are not, and a bound is canonical', () => {
    expect(okConditions(conditions(amount('gte', { min: `1.${'1'.repeat(18)}` })))).toBe(true);
    expect(okConditions(conditions(amount('gte', { min: `1.${'1'.repeat(19)}` })))).toBe(false);
    expect(okConditions(conditions(amount('gte', { min: `${'9'.repeat(18)}` })))).toBe(true);
    expect(okConditions(conditions(amount('gte', { min: `${'9'.repeat(19)}` })))).toBe(false);
    const parsed = automationConditionsSchema.parse(conditions(amount('gte', { min: '10.50' })));
    expect(parsed.items[0]).toMatchObject({ value: { min: '10.5' } });
  });

  it('refuses negative and non-decimal bounds, and accepts negative zero as zero', () => {
    for (const bad of ['-1', '-0.5', '1e3', '1.', '.5', 'abc', '', ' 1', '1,5', '0x10', 'NaN']) {
      expect(okConditions(conditions(amount('gte', { min: bad }))), bad).toBe(false);
    }
    const parsed = automationConditionsSchema.parse(conditions(amount('gte', { min: '-0' })));
    expect(parsed.items[0]).toMatchObject({ value: { min: '0' } });
  });

  it('takes transaction, base or a specific currency for an amount', () => {
    expect(okConditions(conditions(amount('gte', { min: '1' }, { mode: 'base' })))).toBe(true);
    expect(okConditions(conditions(amount('gte', { min: '1' }, { mode: 'specific', code: 'EUR' })))).toBe(true);
    expect(okConditions(conditions(amount('gte', { min: '1' }, { mode: 'specific', code: '' })))).toBe(false);
    expect(okConditions(conditions(amount('gte', { min: '1' }, { mode: 'specific' })))).toBe(false);
    expect(okConditions(conditions(amount('gte', { min: '1' }, { mode: 'other' })))).toBe(false);
  });

  it('takes a transaction type once and a day range inside 1 to 31', () => {
    const type = (value: string) => ({ field: 'transactionType', operator: 'equals', value });
    const days = (min: number, max: number) => ({ field: 'dayOfMonth', operator: 'between', value: { min, max } });
    expect(okConditions(conditions(type('income')))).toBe(true);
    expect(okConditions(conditions(type('transfer')))).toBe(false);
    expect(okConditions(conditions(type('income'), type('expense')))).toBe(false);
    expect(okConditions(conditions(days(1, 31)))).toBe(true);
    expect(okConditions(conditions(days(5, 5)))).toBe(true);
    expect(okConditions(conditions(days(0, 5)))).toBe(false);
    expect(okConditions(conditions(days(1, 32)))).toBe(false);
    expect(okConditions(conditions(days(6, 5)))).toBe(false);
    expect(okConditions(conditions(days(1.5, 5)))).toBe(false);
  });

  it('takes 1 to 10 items, all or any, and no field the app does not support', () => {
    const item = note('contains_any', ['a']);
    expect(okConditions({ match: 'any', items: [item] })).toBe(true);
    expect(okConditions({ match: 'some', items: [item] })).toBe(false);
    expect(okConditions({ match: 'all', items: [] })).toBe(false);
    expect(okConditions({ match: 'all', items: Array(10).fill(item) })).toBe(true);
    expect(okConditions({ match: 'all', items: Array(11).fill(item) })).toBe(false);
    expect(okConditions(conditions({ field: 'merchant', operator: 'contains_any', value: ['a'] }))).toBe(false);
    expect(okConditions(conditions({ field: 'accountGroup', operator: 'in', value: ['a'] }))).toBe(false);
  });
});

describe('actions', () => {
  it('accepts each action with its field', () => {
    expect(
      okActions([
        { type: 'set_category', categoryId: 'c1' },
        { type: 'add_tags', tagIds: ['t1', 't2'] },
        { type: 'set_payee', payeeId: 'p1' },
        { type: 'set_note', mode: 'append', value: 'checked' },
        { type: 'exclude_from_stats' },
      ]),
    ).toBe(true);
  });

  it('takes 1 to 5 actions, each type once', () => {
    expect(okActions([])).toBe(false);
    expect(
      okActions([
        { type: 'set_category', categoryId: 'a' },
        { type: 'set_category', categoryId: 'b' },
      ]),
    ).toBe(false);
    expect(okActions([{ type: 'archive' }])).toBe(false);
    expect(okActions([{ type: 'set_category' }])).toBe(false);
  });

  it('takes 1 to 20 tags and a note of 1 to 200 characters in one of three modes, trimmed', () => {
    expect(okActions([{ type: 'add_tags', tagIds: [] }])).toBe(false);
    expect(okActions([{ type: 'add_tags', tagIds: ids(20) }])).toBe(true);
    expect(okActions([{ type: 'add_tags', tagIds: ids(21) }])).toBe(false);
    expect(okActions([{ type: 'set_note', mode: 'replace', value: 'a'.repeat(200) }])).toBe(true);
    expect(okActions([{ type: 'set_note', mode: 'replace', value: 'a'.repeat(201) }])).toBe(false);
    expect(okActions([{ type: 'set_note', mode: 'replace', value: '   ' }])).toBe(false);
    expect(okActions([{ type: 'set_note', mode: 'swap', value: 'a' }])).toBe(false);
    expect(automationActionsSchema.parse([{ type: 'set_note', mode: 'prepend', value: '  hi  ' }])).toEqual([
      { type: 'set_note', mode: 'prepend', value: 'hi' },
    ]);
  });
});

describe('bodies', () => {
  const valid = {
    name: '  Fuel  ',
    conditions: conditions(note('contains_any', ['fuel'])),
    actions: [{ type: 'set_category', categoryId: 'c1' }],
  };

  it('creates with a trimmed name of 1 to 120 characters, enabled unless said otherwise', () => {
    expect(createAutomationBody.parse(valid)).toMatchObject({ name: 'Fuel', isEnabled: true });
    expect(createAutomationBody.parse({ ...valid, isEnabled: false }).isEnabled).toBe(false);
    expect(createAutomationBody.safeParse({ ...valid, name: '   ' }).success).toBe(false);
    expect(createAutomationBody.safeParse({ ...valid, name: 'a'.repeat(120) }).success).toBe(true);
    expect(createAutomationBody.safeParse({ ...valid, name: 'a'.repeat(121) }).success).toBe(false);
  });

  it('updates any part, but not nothing', () => {
    expect(updateAutomationBody.safeParse({}).success).toBe(false);
    expect(updateAutomationBody.safeParse({ name: 'x' }).success).toBe(true);
    expect(updateAutomationBody.safeParse({ isEnabled: true }).success).toBe(true);
    expect(updateAutomationBody.safeParse({ actions: valid.actions }).success).toBe(true);
    expect(updateAutomationBody.safeParse({ actions: [] }).success).toBe(false);
  });

  it('reorders a list of ids, each once', () => {
    expect(reorderAutomationsBody.safeParse({ ids: ['a', 'b'] }).success).toBe(true);
    expect(reorderAutomationsBody.safeParse({ ids: [] }).success).toBe(true);
    expect(reorderAutomationsBody.safeParse({ ids: ['a', 'a'] }).success).toBe(false);
    expect(reorderAutomationsBody.safeParse({ ids: ids(AUTOMATION_LIMITS.maxAutomations + 1) }).success).toBe(false);
  });
});
