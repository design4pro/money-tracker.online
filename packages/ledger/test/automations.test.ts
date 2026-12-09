import { describe, expect, it } from 'vitest';

import type { AutomationAction, AutomationCondition } from '@mt/shared';

import { runAutomations, type AutomationRow, type AutomationRule, type ExistingRefs } from '../src';

const row = (extra: Partial<AutomationRow> = {}): AutomationRow => ({
  accountId: 'acc1',
  currencyCode: 'USD',
  type: 'expense',
  amount: '25',
  refAmount: '100',
  time: new Date('2026-03-15T12:00:00.000Z'),
  categoryId: null,
  payeeId: null,
  tagIds: [],
  note: null,
  excludeFromStats: false,
  ...extra,
});

const everything: ExistingRefs = {
  categories: new Set(['cat1', 'cat2']),
  tags: new Set(['tag1', 'tag2', 'tag3']),
  payees: new Set(['pay1', 'pay2']),
  accounts: new Set(['acc1', 'acc2']),
};

const rule = (
  id: string,
  items: AutomationCondition[],
  actions: AutomationAction[],
  extra: { position?: number; match?: 'all' | 'any' } = {},
): AutomationRule => ({
  id,
  position: extra.position ?? 0,
  conditions: { match: extra.match ?? 'all', items },
  actions,
});

const note = (operator: string, value: string[]) => ({ field: 'note', operator, value }) as AutomationCondition;
const setCategory = (categoryId = 'cat1'): AutomationAction => ({ type: 'set_category', categoryId });
const always = (): AutomationCondition => ({ field: 'transactionType', operator: 'equals', value: 'expense' });

/** Whether a single condition matches the row, observed through an automation that sets a category. */
const matches = (condition: AutomationCondition, input: AutomationRow = row()) =>
  runAutomations(input, [rule('r', [condition], [setCategory()])], everything).firedId === 'r';

describe('conditions', () => {
  it('matches the text operators case-insensitively on trimmed keywords', () => {
    const input = row({ note: 'Fuel at SHELL station' });
    expect(matches(note('contains_any', ['  shell ', 'tesco']), input)).toBe(true);
    expect(matches(note('contains_any', ['tesco']), input)).toBe(false);
    expect(matches(note('not_contains_any', ['tesco', 'aral']), input)).toBe(true);
    expect(matches(note('not_contains_any', ['FUEL']), input)).toBe(false);
    expect(matches(note('starts_with_any', ['fuel at']), input)).toBe(true);
    expect(matches(note('starts_with_any', ['shell']), input)).toBe(false);
    expect(matches(note('ends_with_any', ['Station']), input)).toBe(true);
    expect(matches(note('ends_with_any', ['fuel']), input)).toBe(false);
    expect(matches(note('equals_any', ['fuel at shell station']), input)).toBe(true);
    expect(matches(note('equals_any', ['fuel']), input)).toBe(false);
  });

  it('reads a missing note as empty, and is_empty is true only for a blank one', () => {
    expect(matches(note('is_empty', []), row({ note: null }))).toBe(true);
    expect(matches(note('is_empty', []), row({ note: '   ' }))).toBe(true);
    expect(matches(note('is_empty', []), row({ note: 'x' }))).toBe(false);
    expect(matches(note('contains_any', ['x']), row({ note: null }))).toBe(false);
    expect(matches(note('not_contains_any', ['x']), row({ note: null }))).toBe(true);
  });

  it('puts no payee outside in and inside not_in', () => {
    const inside: AutomationCondition = { field: 'payee', operator: 'in', value: ['pay1', 'pay2'] };
    const outside: AutomationCondition = { field: 'payee', operator: 'not_in', value: ['pay1'] };
    expect(matches(inside, row({ payeeId: 'pay2' }))).toBe(true);
    expect(matches(inside, row({ payeeId: 'pay9' }))).toBe(false);
    expect(matches(inside, row({ payeeId: null }))).toBe(false);
    expect(matches(outside, row({ payeeId: null }))).toBe(true);
    expect(matches(outside, row({ payeeId: 'pay1' }))).toBe(false);
  });

  it('matches the account of the row', () => {
    expect(matches({ field: 'account', operator: 'in', value: ['acc1'] })).toBe(true);
    expect(matches({ field: 'account', operator: 'in', value: ['acc2'] })).toBe(false);
    expect(matches({ field: 'account', operator: 'not_in', value: ['acc2'] })).toBe(true);
  });

  it('compares an amount exactly, inclusive at both bounds', () => {
    const amount = (
      operator: 'gte' | 'lte' | 'between' | 'equals',
      min?: string,
      max?: string,
    ): AutomationCondition => ({
      field: 'amount',
      operator,
      value: { ...(min !== undefined && { min }), ...(max !== undefined && { max }) },
      currency: { mode: 'transaction' },
    });
    const input = row({ amount: '10.005' });
    expect(matches(amount('gte', '10.005'), input)).toBe(true);
    expect(matches(amount('gte', '10.006'), input)).toBe(false);
    expect(matches(amount('lte', undefined, '10.005'), input)).toBe(true);
    expect(matches(amount('lte', undefined, '10.004'), input)).toBe(false);
    expect(matches(amount('between', '10.005', '10.005'), input)).toBe(true);
    expect(matches(amount('between', '1', '10.004'), input)).toBe(false);
    expect(matches(amount('equals', '10.005'), input)).toBe(true);
    expect(matches(amount('equals', '10.0050001'), input)).toBe(false);
    // The amount is unsigned: an expense of 25 is 25, not -25.
    expect(matches(amount('gte', '0'), row({ type: 'expense', amount: '25' }))).toBe(true);
  });

  it('reads the base amount, or the amount only in a named currency', () => {
    const gte100 = (currency: object) =>
      ({ field: 'amount', operator: 'gte', value: { min: '100' }, currency }) as AutomationCondition;
    expect(matches(gte100({ mode: 'transaction' }))).toBe(false);
    expect(matches(gte100({ mode: 'base' }))).toBe(true);
    expect(matches(gte100({ mode: 'specific', code: 'USD' }), row({ amount: '150' }))).toBe(true);
    expect(matches(gte100({ mode: 'specific', code: 'EUR' }), row({ amount: '150' }))).toBe(false);
  });

  it('matches the transaction type and the UTC day of the month', () => {
    expect(matches({ field: 'transactionType', operator: 'equals', value: 'income' }, row({ type: 'income' }))).toBe(
      true,
    );
    expect(matches({ field: 'transactionType', operator: 'equals', value: 'income' })).toBe(false);
    const days = (min: number, max: number): AutomationCondition => ({
      field: 'dayOfMonth',
      operator: 'between',
      value: { min, max },
    });
    expect(matches(days(15, 15))).toBe(true);
    expect(matches(days(16, 31))).toBe(false);
    // 23:30 UTC on the 31st is still the 31st, whatever the server's zone.
    const late = row({ time: new Date('2026-03-31T23:30:00.000Z') });
    expect(matches(days(31, 31), late)).toBe(true);
    expect(matches(days(1, 1), row({ time: new Date('2026-04-01T00:00:00.000Z') }))).toBe(true);
  });

  it('needs every item for all and one item for any', () => {
    const yes = always();
    const no: AutomationCondition = { field: 'account', operator: 'in', value: ['acc2'] };
    const fires = (match: 'all' | 'any', ...items: AutomationCondition[]) =>
      runAutomations(row(), [rule('r', items, [setCategory()], { match })], everything).firedId === 'r';
    expect(fires('all', yes, yes)).toBe(true);
    expect(fires('all', yes, no)).toBe(false);
    expect(fires('all', no, yes)).toBe(false);
    expect(fires('any', no, yes)).toBe(true);
    expect(fires('any', no, no)).toBe(false);
  });
});

describe('actions', () => {
  const apply = (actions: AutomationAction[], input: AutomationRow = row()) =>
    runAutomations(input, [rule('r', [always()], actions)], everything);

  it('sets a category only on a row that has none', () => {
    expect(apply([setCategory('cat2')]).row.categoryId).toBe('cat2');
    const kept = apply([setCategory('cat2')], row({ categoryId: 'cat1' }));
    expect(kept.row.categoryId).toBe('cat1');
    expect(kept.firedId).toBeNull();
  });

  it('replaces the payee, also one the row has', () => {
    expect(apply([{ type: 'set_payee', payeeId: 'pay2' }], row({ payeeId: 'pay1' })).row.payeeId).toBe('pay2');
    expect(apply([{ type: 'set_payee', payeeId: 'pay2' }]).row.payeeId).toBe('pay2');
  });

  it('adds tags once, counts as applied when they are all there, and stops at 20', () => {
    const tags = (tagIds: string[]): AutomationAction => ({ type: 'add_tags', tagIds });
    expect(apply([tags(['tag1', 'tag2'])], row({ tagIds: ['tag2', 'tag3'] })).row.tagIds).toEqual([
      'tag2',
      'tag3',
      'tag1',
    ]);

    const present = apply([tags(['tag1'])], row({ tagIds: ['tag1'] }));
    expect(present.firedId).toBe('r');
    expect(present.row.tagIds).toEqual(['tag1']);

    const full = Array.from({ length: 20 }, (_, i) => `t${i}`);
    const tooMany = apply([tags(['tag1'])], row({ tagIds: full }));
    expect(tooMany.firedId).toBeNull();
    expect(tooMany.row.tagIds).toEqual(full);
    expect(apply([tags(['tag1'])], row({ tagIds: full.slice(1) })).row.tagIds).toHaveLength(20);
  });

  it('replaces, appends to and prepends to the note, with one space and trimmed', () => {
    const set = (mode: 'replace' | 'append' | 'prepend', value: string, current: string | null) =>
      apply([{ type: 'set_note', mode, value }], row({ note: current })).row.note;
    expect(set('replace', 'checked', 'old')).toBe('checked');
    expect(set('append', 'checked', 'old')).toBe('old checked');
    expect(set('prepend', 'checked', 'old')).toBe('checked old');
    expect(set('append', 'checked', null)).toBe('checked');
    expect(set('prepend', 'checked', '  ')).toBe('checked');
    expect(set('append', 'checked', '  old  ')).toBe('old   checked');
  });

  it('cuts a note at 2048 characters', () => {
    const long = 'a'.repeat(2040);
    const note = apply([{ type: 'set_note', mode: 'append', value: 'b'.repeat(100) }], row({ note: long })).row.note!;
    expect(note).toHaveLength(2048);
    expect(note.endsWith('b'.repeat(7))).toBe(true);
    expect(
      apply([{ type: 'set_note', mode: 'prepend', value: 'b'.repeat(100) }], row({ note: long })).row.note,
    ).toHaveLength(2048);
  });

  it('excludes a row from statistics, and skips one that is already out', () => {
    expect(apply([{ type: 'exclude_from_stats' }]).row.excludeFromStats).toBe(true);
    expect(apply([{ type: 'exclude_from_stats' }], row({ excludeFromStats: true })).firedId).toBeNull();
  });

  it('leaves the row it was given alone', () => {
    const input = row({ tagIds: ['tag1'] });
    const result = apply([setCategory(), { type: 'add_tags', tagIds: ['tag2'] }], input);
    expect(input).toEqual(row({ tagIds: ['tag1'] }));
    expect(result.row).toMatchObject({ categoryId: 'cat1', tagIds: ['tag1', 'tag2'] });
  });
});

describe('which automation wins', () => {
  const byNote = (id: string, keyword: string, actions: AutomationAction[], position = 0) =>
    rule(id, [note('contains_any', [keyword])], actions, { position });

  it('returns the row unchanged and nothing fired when no automation matches', () => {
    const input = row({ note: 'rent' });
    const result = runAutomations(input, [byNote('a', 'fuel', [setCategory()])], everything);
    expect(result).toEqual({ row: input, firedId: null, pauses: [] });
  });

  it('lets the first match by position win, and the other one after a reorder', () => {
    const input = row({ note: 'fuel' });
    const a = byNote('a', 'fuel', [setCategory('cat1')], 0);
    const b = byNote('b', 'fuel', [setCategory('cat2')], 1);
    expect(runAutomations(input, [b, a], everything)).toMatchObject({ firedId: 'a', row: { categoryId: 'cat1' } });
    expect(runAutomations(input, [{ ...a, position: 2 }, b], everything)).toMatchObject({
      firedId: 'b',
      row: { categoryId: 'cat2' },
    });
  });

  it('breaks a tie of positions by id', () => {
    const input = row({ note: 'fuel' });
    const high = byNote('b', 'fuel', [setCategory('cat2')], 4);
    const low = byNote('a', 'fuel', [setCategory('cat1')], 4);
    expect(runAutomations(input, [high, low], everything).firedId).toBe('a');
  });

  it('falls through a match whose every action was skipped', () => {
    const input = row({ note: 'fuel', categoryId: 'cat1' });
    const skipped = byNote('a', 'fuel', [setCategory('cat2')], 0);
    const next = byNote('b', 'fuel', [{ type: 'set_payee', payeeId: 'pay1' }], 1);
    expect(runAutomations(input, [skipped, next], everything)).toMatchObject({
      firedId: 'b',
      row: { categoryId: 'cat1', payeeId: 'pay1' },
    });
  });

  it('still adds the tags of an automation whose category was skipped, and stops there', () => {
    const input = row({ note: 'fuel', categoryId: 'cat1' });
    const first = byNote('a', 'fuel', [setCategory('cat2'), { type: 'add_tags', tagIds: ['tag1'] }], 0);
    const second = byNote('b', 'fuel', [{ type: 'set_payee', payeeId: 'pay1' }], 1);
    const result = runAutomations(input, [first, second], everything);
    expect(result.firedId).toBe('a');
    expect(result.row).toMatchObject({ categoryId: 'cat1', tagIds: ['tag1'], payeeId: null });
  });

  it('counts a tag the row already has as a firing that stops the run', () => {
    const input = row({ note: 'fuel', tagIds: ['tag1'] });
    const first = byNote('a', 'fuel', [{ type: 'add_tags', tagIds: ['tag1'] }], 0);
    const second = byNote('b', 'fuel', [setCategory()], 1);
    expect(runAutomations(input, [first, second], everything)).toMatchObject({
      firedId: 'a',
      row: { categoryId: null },
    });
  });

  it('falls through when the row is already excluded', () => {
    const input = row({ note: 'fuel', excludeFromStats: true });
    const first = byNote('a', 'fuel', [{ type: 'exclude_from_stats' }], 0);
    const second = byNote('b', 'fuel', [setCategory()], 1);
    expect(runAutomations(input, [first, second], everything).firedId).toBe('b');
  });
});

describe('a deleted reference', () => {
  const input = row({ note: 'fuel' });
  const fuel = (id: string, actions: AutomationAction[], position: number, items: AutomationCondition[] = []) =>
    rule(id, [note('contains_any', ['fuel']), ...items], actions, { position });

  it('pauses a match that names a missing category, skips it and lets the next fire', () => {
    const broken = fuel('a', [setCategory('gone')], 0);
    const next = fuel('b', [setCategory('cat2')], 1);
    expect(runAutomations(input, [broken, next], everything)).toEqual({
      row: { ...input, categoryId: 'cat2' },
      firedId: 'b',
      pauses: [{ automationId: 'a', refType: 'category', refId: 'gone' }],
    });
  });

  it('finds a missing tag, payee or account, in a condition or an action', () => {
    const pauses = (automation: AutomationRule) => runAutomations(input, [automation], everything).pauses;
    expect(pauses(fuel('a', [{ type: 'add_tags', tagIds: ['tag1', 'gone'] }], 0))).toEqual([
      { automationId: 'a', refType: 'tag', refId: 'gone' },
    ]);
    expect(pauses(fuel('a', [{ type: 'set_payee', payeeId: 'gone' }], 0))).toEqual([
      { automationId: 'a', refType: 'payee', refId: 'gone' },
    ]);
    expect(pauses(fuel('a', [setCategory()], 0, [{ field: 'account', operator: 'not_in', value: ['gone'] }]))).toEqual([
      { automationId: 'a', refType: 'account', refId: 'gone' },
    ]);
    expect(pauses(fuel('a', [setCategory()], 0, [{ field: 'payee', operator: 'not_in', value: ['gone'] }]))).toEqual([
      { automationId: 'a', refType: 'payee', refId: 'gone' },
    ]);
  });

  it('leaves an automation that does not match alone, whatever it names', () => {
    const quiet = rule('a', [note('contains_any', ['rent'])], [setCategory('gone')]);
    expect(runAutomations(input, [quiet], everything)).toEqual({ row: input, firedId: null, pauses: [] });
  });

  it('pauses every broken match it passes, each once', () => {
    const one = fuel('a', [setCategory('gone')], 0);
    const two = fuel('b', [{ type: 'set_payee', payeeId: 'gone' }], 1);
    expect(runAutomations(input, [one, two], everything).pauses).toEqual([
      { automationId: 'a', refType: 'category', refId: 'gone' },
      { automationId: 'b', refType: 'payee', refId: 'gone' },
    ]);
  });
});
