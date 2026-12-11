import { describe, expect, it } from 'vitest';

import { refundEditRefusal, refundRefusal, type RefundRow, type RefundShare } from '../src';

const row = (id: string, fields: Partial<RefundRow> = {}): RefundRow => ({
  id,
  type: 'income',
  amount: '30',
  currencyCode: 'USD',
  isPlanned: false,
  trashed: false,
  transferId: null,
  ...fields,
});

const purchase = (id = 'purchase', fields: Partial<RefundRow> = {}) =>
  row(id, { type: 'expense', amount: '100', ...fields });
const refund = (id = 'refund', fields: Partial<RefundRow> = {}) => row(id, fields);

const share = (originalId: string, refundId: string, amount: string | null = null): RefundShare => ({
  originalId,
  refundId,
  amount,
});

/** The refusal of `link` as `[error name, message]`, given the stored rows and links. */
function refusal(link: RefundShare, rows: RefundRow[], links: RefundShare[] = []) {
  const found = refundRefusal(link, new Map(rows.map((r) => [r.id, r])), links);
  return found && [found.name, found.message];
}

const invalid = (message: RegExp) => ['ValidationError', expect.stringMatching(message)];

describe('refundRefusal', () => {
  const link = share('purchase', 'refund');

  it('accepts a whole refund and a part of it', () => {
    expect(refusal(link, [purchase(), refund()])).toBeNull();
    expect(refusal(share('purchase', 'refund', '10'), [purchase(), refund()])).toBeNull();
  });

  it('accepts an income as the original and an expense as its refund', () => {
    expect(refusal(share('refund', 'purchase', '30'), [purchase('purchase', { amount: '30' }), refund()])).toBeNull();
  });

  it('refuses a transaction as its own refund', () => {
    expect(refusal(share('purchase', 'purchase'), [purchase()])).toEqual(invalid(/cannot refund itself/));
  });

  it('refuses two transactions of the same type', () => {
    expect(refusal(link, [purchase(), refund('refund', { type: 'expense' })])).toEqual(invalid(/one income and one/));
  });

  it.each([
    ['planned', { isPlanned: true }, /is planned/],
    ['in the trash', { trashed: true }, /in the trash/],
    ['a transfer leg', { transferId: 't1' }, /part of a transfer/],
  ] as const)('refuses either side when it is %s', (_, fields, message) => {
    expect(refusal(link, [purchase('purchase', fields), refund()])).toEqual(invalid(message));
    expect(refusal(link, [purchase(), refund('refund', fields)])).toEqual(invalid(message));
  });

  it('refuses an original that is itself a refund', () => {
    const rows = [purchase(), refund(), purchase('earlier', { type: 'income' })];
    expect(refusal(link, rows, [share('earlier', 'purchase')])).toEqual(invalid(/is itself a refund/));
  });

  it('refuses a refund that is itself refunded', () => {
    const rows = [purchase(), refund(), purchase('later')];
    expect(refusal(link, rows, [share('refund', 'later')])).toEqual(invalid(/is itself refunded/));
  });

  it('answers a conflict for a pair that is already linked', () => {
    expect(refusal(link, [purchase(), refund()], [share('purchase', 'refund', '10')])).toEqual([
      'ConflictError',
      expect.stringMatching(/already linked/),
    ]);
  });

  it.each(['0', '-1', '30.01'])('refuses a share of %s of a refund of 30', (amount) => {
    expect(refusal(share('purchase', 'refund', amount), [purchase(), refund()])).toEqual(
      invalid(/above 0 and at most 30/),
    );
  });

  it("refuses shares that add up to more than the refund's amount", () => {
    const rows = [purchase(), refund(), purchase('other')];
    const taken = [share('other', 'refund', '20')];
    expect(refusal(share('purchase', 'refund', '10'), rows, taken)).toBeNull();
    expect(refusal(share('purchase', 'refund', '10.01'), rows, taken)).toEqual(invalid(/more than the refund/));
  });

  it("refuses same-currency shares that add up to more than the original's amount", () => {
    // The first refund is linked as a whole, so its share is its whole amount.
    const rows = [purchase(), refund('first', { amount: '80' }), refund()];
    const taken = [share('purchase', 'first')];
    expect(refusal(share('purchase', 'refund', '20'), rows, taken)).toBeNull();
    expect(refusal(share('purchase', 'refund', '20.01'), rows, taken)).toEqual(invalid(/more than the original/));
  });

  it('counts a share whose refund is in the trash', () => {
    const rows = [purchase(), refund('first', { amount: '80', trashed: true }), refund()];
    expect(refusal(link, rows, [share('purchase', 'first')])).toEqual(invalid(/more than the original/));
  });

  it('counts a share whose original is in the trash', () => {
    const rows = [purchase(), refund(), purchase('gone', { trashed: true })];
    expect(refusal(share('purchase', 'refund', '10'), rows, [share('gone', 'refund', '25')])).toEqual(
      invalid(/more than the refund/),
    );
  });

  it('never caps the original side for a refund in another currency', () => {
    const rows = [purchase(), refund('refund', { amount: '500', currencyCode: 'PLN' })];
    expect(refusal(link, rows)).toBeNull();
  });

  it("leaves another currency's shares out of the original's cap", () => {
    const rows = [purchase(), refund('abroad', { amount: '500', currencyCode: 'PLN' }), refund()];
    expect(refusal(link, rows, [share('purchase', 'abroad')])).toBeNull();
  });

  it('refuses a whole-refund link beside a partial one, either way round', () => {
    const rows = [purchase(), refund(), purchase('other')];
    expect(refusal(link, rows, [share('other', 'refund', '10')])).toEqual(invalid(/as a whole/));
    expect(refusal(share('purchase', 'refund', '10'), rows, [share('other', 'refund')])).toEqual(invalid(/as a whole/));
  });

  it('adds shares as decimals, not as floats', () => {
    const rows = [purchase(), refund('refund', { amount: '0.3' }), purchase('other')];
    expect(refusal(share('purchase', 'refund', '0.2'), rows, [share('other', 'refund', '0.1')])).toBeNull();
  });
});

describe('refundEditRefusal', () => {
  /** The refusal message of editing the purchase from 100 to `fields`, with these links to these refunds. */
  const edit = (fields: Partial<RefundRow>, links: RefundShare[], refunds: RefundRow[]) =>
    refundEditRefusal(purchase(), purchase('purchase', fields), links, new Map(refunds.map((r) => [r.id, r])))
      ?.message ?? null;

  it('allows any edit of a transaction without links', () => {
    expect(edit({ type: 'income', amount: '1' }, [], [])).toBeNull();
  });

  it('refuses a new type', () => {
    expect(edit({ type: 'income' }, [share('purchase', 'refund')], [refund()])).toMatch(/remove its refund links/);
  });

  it('adds decimal shares exactly', () => {
    const links = [share('purchase', 'a', '0.1'), share('purchase', 'b', '0.2')];
    const refunds = [refund('a'), refund('b')];

    expect(edit({ amount: '0.3' }, links, refunds)).toBeNull();
    expect(edit({ amount: '0.29999999' }, links, refunds)).toMatch(/hold 0\.3;/);
  });

  it('does not count a refund in another currency against the original', () => {
    expect(
      edit({ amount: '1' }, [share('purchase', 'refund')], [refund('refund', { currencyCode: 'PLN' })]),
    ).toBeNull();
  });
});
