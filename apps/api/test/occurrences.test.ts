import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { OccurrenceDto, OccurrencePageDto, RecurringPaymentDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { recordDueRecurring } from '../src/lib/recurring';
import { finishChange, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;
let accountId: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
  const account = await alice.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '1000' },
  });
  if (account.status !== 201) throw new Error(`account not created: ${account.status}`);
  accountId = account.body.id;
});

/** A monthly 40 "Rent" from 31 Jan 2026 unless `body` says otherwise. */
async function createRule(body: Record<string, unknown> = {}): Promise<string> {
  const res = await alice.json('/api/recurring', {
    body: { name: 'Rent', accountId, type: 'expense', amount: '40', unit: 'month', startDate: '2026-01-31', ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

async function post(path: string): Promise<void> {
  expect((await alice.json(path, { method: 'POST' })).status).toBe(200);
}
const record = (ruleId: string) => post(`/api/recurring/${ruleId}/record`);
const skip = (ruleId: string) => post(`/api/recurring/${ruleId}/skip`);

async function list(ruleId: string, query = ''): Promise<OccurrencePageDto> {
  const res = await alice.json<OccurrencePageDto>(`/api/recurring/${ruleId}/occurrences${query}`);
  expect(res.status).toBe(200);
  return res.body;
}
const statuses = (page: OccurrencePageDto) => page.items.map((item) => [item.day, item.status]);

describe('GET /recurring/:id/occurrences', () => {
  it('lists from the next occurrence back, with the payment of a recorded one and a skipped one not paid', async () => {
    const ruleId = await createRule();
    await record(ruleId);
    await skip(ruleId);

    const page = await list(ruleId);
    expect(statuses(page)).toEqual([
      ['2026-03-31', 'next'],
      ['2026-02-28', 'not_paid'],
      ['2026-01-31', 'paid'],
    ]);
    const [transaction] = (await alice.json<{ items: { id: string }[] }>('/api/transactions')).body.items;
    expect(page.items[2]!.payment).toEqual({
      transactionId: transaction!.id,
      accountId,
      currencyCode: 'USD',
      amount: '40',
      time: '2026-01-31T12:00:00.000Z',
    });
    expect(page.items[0]!.payment).toBeNull();
    expect(page.items[1]!.payment).toBeNull();
    expect(page.nextBefore).toBeNull();
  });
});

describe('GET /recurring/:id/occurrences pages', () => {
  it('pages back by `before` until `nextBefore` is null at the start date', async () => {
    const ruleId = await createRule();
    for (let i = 0; i < 4; i++) await skip(ruleId);

    const first = await list(ruleId, '?limit=2');
    expect(statuses(first)).toEqual([
      ['2026-05-31', 'next'],
      ['2026-04-30', 'not_paid'],
    ]);
    expect(first.nextBefore).toBe('2026-04-30');

    const second = await list(ruleId, `?limit=2&before=${first.nextBefore}`);
    expect(second.items.map((item) => item.day)).toEqual(['2026-03-31', '2026-02-28']);
    expect(second.nextBefore).toBe('2026-02-28');

    const last = await list(ruleId, `?limit=2&before=${second.nextBefore}`);
    expect(last.items.map((item) => item.day)).toEqual(['2026-01-31']);
    expect(last.nextBefore).toBeNull();
    expect(await list(ruleId, '?before=2026-01-31')).toEqual({ items: [], nextBefore: null });
  });

  it('gives 24 occurrences a page by default and refuses a bad `before` or `limit`', async () => {
    const ruleId = await createRule({ unit: 'day', startDate: '2026-01-01' });
    for (let i = 0; i < 25; i++) await skip(ruleId);

    const page = await list(ruleId);
    expect(page.items).toHaveLength(24);
    expect(page.nextBefore).toBe('2026-01-03');
    expect((await list(ruleId, '?limit=100')).items).toHaveLength(26);

    for (const query of ['before=2026-02-30', 'before=yesterday', 'before=', 'limit=0', 'limit=101', 'limit=1.5']) {
      expect((await alice.json(`/api/recurring/${ruleId}/occurrences?${query}`)).status, query).toBe(422);
    }
  });
});

describe('GET /recurring/:id/occurrences statuses and rules', () => {
  it('shows an occurrence whose payment is in the trash as not paid', async () => {
    const ruleId = await createRule();
    await record(ruleId);
    const paid = (await list(ruleId)).items[1]!;
    expect(paid.status).toBe('paid');
    const trashed = await alice.json(`/api/transactions/${paid.payment!.transactionId}/trash`, { method: 'POST' });
    expect(trashed.status).toBe(204);

    expect((await list(ruleId)).items[1]).toEqual({
      day: '2026-01-31',
      status: 'not_paid',
      payment: null,
      expected: { amount: '40', currencyCode: 'USD' },
    });
  });

  it('lists an ended rule from its last occurrence and a paused one as any other', async () => {
    const ended = await createRule({ endDate: '2026-03-15' });
    await record(ended);
    await record(ended);
    expect(statuses(await list(ended))).toEqual([
      ['2026-02-28', 'paid'],
      ['2026-01-31', 'paid'],
    ]);

    const paused = await createRule({ name: 'Gym' });
    expect((await alice.json(`/api/recurring/${paused}`, { method: 'PATCH', body: { status: 'paused' } })).status).toBe(
      200,
    );
    expect(statuses(await list(paused))).toEqual([['2026-01-31', 'next']]);
  });

  it('is 404 for an unknown rule and for another user’s', async () => {
    const ruleId = await createRule();
    expect((await bob.json(`/api/recurring/${ruleId}/occurrences`)).status).toBe(404);
    expect((await alice.json('/api/recurring/missing/occurrences')).status).toBe(404);
  });
});

type ActionBody = { occurrence: OccurrenceDto; recurringPayment: RecurringPaymentDto };
const act = (action: 'record' | 'unmatch', ruleId: string, day: string, client: Client = alice) =>
  client.json<ActionBody>(`/api/recurring/${ruleId}/occurrences/${day}/${action}`, { method: 'POST' });

/** Records an occurrence by its day and holds the ledger to its invariant afterwards. */
async function recordDay(ruleId: string, day: string): Promise<ActionBody> {
  const res = await act('record', ruleId, day);
  expect(res.status).toBe(200);
  expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  return res.body;
}

const balance = async () => (await alice.json(`/api/accounts/${accountId}`)).body.currentBalance as string;
const transactions = async () =>
  (await alice.json<{ items: Record<string, unknown>[] }>('/api/transactions')).body.items;
const transaction = async (id: string) => (await transactions()).find((item) => item.id === id);
const nextDate = async (ruleId: string) =>
  (await alice.json<RecurringPaymentDto[]>('/api/recurring')).body.find((rule) => rule.id === ruleId)!.nextDate;

describe('POST /recurring/:id/occurrences/:day/record', () => {
  it('records the next occurrence on its day and moves the cursor to the one after', async () => {
    const ruleId = await createRule();

    const { occurrence, recurringPayment } = await recordDay(ruleId, '2026-01-31');

    expect(occurrence).toEqual({
      day: '2026-01-31',
      status: 'paid',
      payment: {
        transactionId: expect.any(String),
        accountId,
        currencyCode: 'USD',
        amount: '40',
        time: '2026-01-31T12:00:00.000Z',
      },
      expected: null,
    });
    expect(recurringPayment).toMatchObject({ id: ruleId, nextDate: '2026-02-28', paymentCount: 1 });
    expect(await transaction(occurrence.payment!.transactionId)).toMatchObject({
      note: 'Rent',
      type: 'expense',
      recurringId: ruleId,
      occurrenceDate: '2026-01-31',
    });
    expect(await balance()).toBe('960');
  });
});

/** Stores USD to PLN quotes (as EUR crosses) and makes PLN the base currency. */
async function useZloty(rates: [day: string, usdInZloty: string][]): Promise<void> {
  await storeRates(
    getDb(env.DB),
    'test',
    rates.flatMap(([date, rate]) => [
      { baseCode: 'EUR', quoteCode: 'USD', date, rate: '1' },
      { baseCode: 'EUR', quoteCode: 'PLN', date, rate },
    ]),
  );
  expect((await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } })).status).toBe(202);
  await finishChange(alice.userId);
}

describe('recording an earlier occurrence', () => {
  it('prices it at that day’s rate and leaves the cursor where it was', async () => {
    const ruleId = await createRule();
    await skip(ruleId);
    await skip(ruleId);
    await useZloty([
      ['2026-01-30', '4'],
      ['2026-02-27', '5'],
    ]);

    const { occurrence, recurringPayment } = await recordDay(ruleId, '2026-01-31');

    expect(occurrence.status).toBe('paid');
    expect(recurringPayment.nextDate).toBe('2026-03-31');
    expect(await transaction(occurrence.payment!.transactionId)).toMatchObject({ amount: '40', refAmount: '160' });
    expect(await nextDate(ruleId)).toBe('2026-03-31');
  });
});

describe('recording and unmatching are refused', () => {
  const refusal = async (action: 'record' | 'unmatch', ruleId: string, day: string, client?: Client) => {
    const res = await act(action, ruleId, day, client);
    return [res.status, (res.body as unknown as { error: string }).error];
  };
  const notFound = [404, 'NotFoundError'];
  const conflict = [409, 'ConflictError'];

  it.each(['record', 'unmatch'] as const)(
    '%s: 404 for an unknown or foreign rule and a day that is no occurrence, 409 after the next one',
    async (action) => {
      const ruleId = await createRule({ endDate: '2026-04-15' });
      expect(await refusal(action, 'missing', '2026-01-31')).toEqual(notFound);
      expect(await refusal(action, ruleId, '2026-01-31', bob)).toEqual(notFound);
      // Off the schedule, before the start, after the end, not a real day, not a day.
      for (const day of ['2026-02-27', '2025-12-31', '2026-04-30', '2026-02-31', 'today']) {
        expect(await refusal(action, ruleId, day), day).toEqual(notFound);
      }
      expect(await refusal(action, ruleId, '2026-02-28')).toEqual(conflict);
      expect(await transactions()).toEqual([]);
      expect(await nextDate(ruleId)).toBe('2026-01-31');
    },
  );

  it('record: 409 on an occurrence that already has a payment; unmatch: 409 on one with none', async () => {
    const ruleId = await createRule();
    await recordDay(ruleId, '2026-01-31');
    expect(await refusal('record', ruleId, '2026-01-31')).toEqual(conflict);
    expect(await refusal('unmatch', ruleId, '2026-02-28')).toEqual(conflict);
    expect(await transactions()).toHaveLength(1);
  });

  it('record: 422 without a rate on or before the day, with nothing written', async () => {
    const ruleId = await createRule();
    await useZloty([['2026-02-01', '4']]);

    const res = await act('record', ruleId, '2026-01-31');

    expect(res.status).toBe(422);
    expect(res.body).toEqual({ error: 'ValidationError', message: 'no exchange rate USD/PLN on or before 2026-01-31' });
    expect(await transactions()).toEqual([]);
    expect(await nextDate(ruleId)).toBe('2026-01-31');
  });
});

describe('paused and ended recurring payments', () => {
  it('records and unmatches on a paused one', async () => {
    const ruleId = await createRule();
    expect((await alice.json(`/api/recurring/${ruleId}`, { method: 'PATCH', body: { status: 'paused' } })).status).toBe(
      200,
    );

    expect((await recordDay(ruleId, '2026-01-31')).recurringPayment).toMatchObject({
      status: 'paused',
      nextDate: '2026-02-28',
    });
    expect((await act('unmatch', ruleId, '2026-01-31')).status).toBe(200);
  });

  it('records an earlier occurrence of an ended one', async () => {
    const ruleId = await createRule({ endDate: '2026-03-15' });
    await skip(ruleId);
    await skip(ruleId);

    const { occurrence, recurringPayment } = await recordDay(ruleId, '2026-01-31');

    expect(occurrence.status).toBe('paid');
    expect(recurringPayment.nextDate).toBeNull();
  });
});

describe('POST /recurring/:id/occurrences/:day/unmatch', () => {
  it('keeps the transaction unchanged without its mark, and the cursor where it was', async () => {
    const ruleId = await createRule();
    const { occurrence } = await recordDay(ruleId, '2026-01-31');
    const paid = (await transaction(occurrence.payment!.transactionId))!;

    const res = await act('unmatch', ruleId, '2026-01-31');

    expect(res.status).toBe(200);
    expect(res.body.occurrence).toEqual({
      day: '2026-01-31',
      status: 'not_paid',
      payment: null,
      expected: { amount: '40', currencyCode: 'USD' },
    });
    expect(res.body.recurringPayment).toMatchObject({ nextDate: '2026-02-28', paymentCount: 0 });
    expect(await transaction(occurrence.payment!.transactionId)).toEqual({
      ...paid,
      recurringId: null,
      occurrenceDate: null,
      updatedAt: expect.any(String),
    });
    expect(await balance()).toBe('960');
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });
});

describe('a payment in the trash', () => {
  const move = async (id: string, to: 'trash' | 'restore') => {
    expect((await alice.request(`/api/transactions/${id}/${to}`, { method: 'POST' })).status).toBe(204);
  };

  it('gives up its mark when the occurrence is recorded again, and comes back as an ordinary transaction', async () => {
    const ruleId = await createRule();
    const first = (await recordDay(ruleId, '2026-01-31')).occurrence.payment!.transactionId;
    await move(first, 'trash');

    const second = (await recordDay(ruleId, '2026-01-31')).occurrence.payment!.transactionId;
    await move(first, 'restore');

    expect(second).not.toBe(first);
    expect(await transaction(first)).toMatchObject({ recurringId: null, occurrenceDate: null });
    expect((await list(ruleId)).items[1]!.payment!.transactionId).toBe(second);
    expect(await balance()).toBe('920');
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('pays its occurrence again when restored with no replacement', async () => {
    const ruleId = await createRule();
    const id = (await recordDay(ruleId, '2026-01-31')).occurrence.payment!.transactionId;
    await move(id, 'trash');
    await move(id, 'restore');

    expect((await list(ruleId)).items[1]).toMatchObject({ status: 'paid', payment: { transactionId: id } });
  });
});

/** An ordinary transaction entered by hand: 12 USD of Wallet on 3 Feb 2026 unless `body` says otherwise. */
async function addTransaction(body: Record<string, unknown> = {}, client: Client = alice): Promise<string> {
  const res = await client.json('/api/transactions', {
    body: { accountId, type: 'expense', amount: '12', time: '2026-02-03T09:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const match = (ruleId: string, day: string, transactionId: string, client: Client = alice) =>
  client.json<ActionBody>(`/api/recurring/${ruleId}/occurrences/${day}/match`, { body: { transactionId } });

/** Matches a transaction to an occurrence and holds the ledger to its invariant afterwards. */
async function matchDay(ruleId: string, day: string, transactionId: string): Promise<ActionBody> {
  const res = await match(ruleId, day, transactionId);
  expect(res.status).toBe(200);
  expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  return res.body;
}

describe('POST /recurring/:id/occurrences/:day/match', () => {
  it('sets only the mark on the transaction and moves the cursor past the next occurrence', async () => {
    const ruleId = await createRule();
    const category = await alice.json('/api/categories', { body: { name: 'Home' } });
    const payee = await alice.json('/api/payees', { body: { name: 'Landlord' } });
    const tag = await alice.json('/api/tags', { body: { name: 'flat', color: '#112233' } });
    const id = await addTransaction({
      categoryId: category.body.id,
      payeeId: payee.body.id,
      tagIds: [tag.body.id],
      note: 'February, in cash',
    });
    const before = (await transaction(id))!;

    const { occurrence, recurringPayment } = await matchDay(ruleId, '2026-01-31', id);

    expect(occurrence).toEqual({
      day: '2026-01-31',
      status: 'paid',
      payment: {
        transactionId: id,
        accountId,
        currencyCode: 'USD',
        amount: '12',
        time: '2026-02-03T09:00:00.000Z',
      },
      expected: null,
    });
    expect(recurringPayment).toMatchObject({ id: ruleId, nextDate: '2026-02-28', paymentCount: 1 });
    expect(await transaction(id)).toEqual({
      ...before,
      recurringId: ruleId,
      occurrenceDate: '2026-01-31',
      updatedAt: expect.any(String),
    });
    expect(await balance()).toBe('988');
  });

  it('leaves the cursor where it was for an earlier occurrence', async () => {
    const ruleId = await createRule();
    await skip(ruleId);
    await skip(ruleId);

    const { occurrence, recurringPayment } = await matchDay(ruleId, '2026-01-31', await addTransaction());

    expect(occurrence.status).toBe('paid');
    expect(recurringPayment.nextDate).toBe('2026-03-31');
    expect(await nextDate(ruleId)).toBe('2026-03-31');
  });
});

describe('matching is refused', () => {
  const refusal = async (ruleId: string, day: string, transactionId: string, client?: Client) => {
    const res = await match(ruleId, day, transactionId, client);
    return [res.status, (res.body as unknown as { error: string }).error];
  };
  const notFound = [404, 'NotFoundError'];
  const conflict = [409, 'ConflictError'];
  const invalid = [422, 'ValidationError'];

  it('404 for an unknown or foreign rule or transaction and a day that is no occurrence, 409 after the next one', async () => {
    const ruleId = await createRule({ endDate: '2026-04-15' });
    const id = await addTransaction();
    const bobAccount = await bob.json('/api/accounts', {
      body: { name: 'Bob', currencyCode: 'USD', initialBalance: '0' },
    });
    const foreign = await addTransaction({ accountId: bobAccount.body.id }, bob);

    expect(await refusal('missing', '2026-01-31', id)).toEqual(notFound);
    expect(await refusal(ruleId, '2026-01-31', foreign, bob)).toEqual(notFound);
    expect(await refusal(ruleId, '2026-01-31', 'missing')).toEqual(notFound);
    expect(await refusal(ruleId, '2026-01-31', foreign)).toEqual(notFound);
    // Off the schedule, before the start, after the end, not a real day, not a day.
    for (const day of ['2026-02-27', '2025-12-31', '2026-04-30', '2026-02-31', 'today']) {
      expect(await refusal(ruleId, day, id), day).toEqual(notFound);
    }
    expect(await refusal(ruleId, '2026-02-28', id)).toEqual(conflict);
    expect(await transaction(id)).toMatchObject({ recurringId: null, occurrenceDate: null });
    expect(await nextDate(ruleId)).toBe('2026-01-31');
  });

  it('422 for a planned, trashed or other-type transaction, and for no transaction at all', async () => {
    const ruleId = await createRule();
    const planned = await addTransaction({ isPlanned: true });
    const trashed = await addTransaction();
    expect((await alice.request(`/api/transactions/${trashed}/trash`, { method: 'POST' })).status).toBe(204);
    const income = await addTransaction({ type: 'income' });

    for (const id of [planned, trashed, income]) expect(await refusal(ruleId, '2026-01-31', id)).toEqual(invalid);
    expect((await alice.json(`/api/recurring/${ruleId}/occurrences/2026-01-31/match`, { body: {} })).status).toBe(422);
    expect((await list(ruleId)).items[0]).toMatchObject({ status: 'next', payment: null });
    expect(await nextDate(ruleId)).toBe('2026-01-31');
  });

  it('409 onto a paid occurrence until it is unmatched, and for a transaction that already pays one', async () => {
    const ruleId = await createRule();
    const other = await createRule({ name: 'Gym' });
    const recorded = (await recordDay(ruleId, '2026-01-31')).occurrence.payment!.transactionId;
    const id = await addTransaction();

    expect(await refusal(ruleId, '2026-01-31', id)).toEqual(conflict);
    expect(await refusal(ruleId, '2026-01-31', recorded)).toEqual(conflict);
    expect(await refusal(other, '2026-01-31', recorded)).toEqual(conflict);
    expect(await refusal(ruleId, '2026-02-28', recorded)).toEqual(conflict);
    expect(await nextDate(ruleId)).toBe('2026-02-28');

    expect((await act('unmatch', ruleId, '2026-01-31')).status).toBe(200);
    expect((await matchDay(ruleId, '2026-01-31', id)).occurrence.payment!.transactionId).toBe(id);
  });
});

describe('what a match accepts', () => {
  it('takes the mark away from a trashed payment, which comes back as an ordinary transaction', async () => {
    const ruleId = await createRule();
    const first = (await recordDay(ruleId, '2026-01-31')).occurrence.payment!.transactionId;
    expect((await alice.request(`/api/transactions/${first}/trash`, { method: 'POST' })).status).toBe(204);
    const id = await addTransaction();

    await matchDay(ruleId, '2026-01-31', id);
    expect((await alice.request(`/api/transactions/${first}/restore`, { method: 'POST' })).status).toBe(204);

    expect(await transaction(first)).toMatchObject({ recurringId: null, occurrenceDate: null });
    expect((await list(ruleId)).items[1]!.payment!.transactionId).toBe(id);
    expect(await balance()).toBe('948');
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('takes a transfer leg on another account', async () => {
    const ruleId = await createRule();
    const from = await alice.json('/api/accounts', {
      body: { name: 'Card', currencyCode: 'USD', initialBalance: '100' },
    });
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: from.body.id,
        toAccountId: accountId,
        fromAmount: '70',
        toAmount: '70',
        time: '2026-02-10T09:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);
    const leg = (await transactions()).find((item) => item.accountId === from.body.id)!;

    const { occurrence } = await matchDay(ruleId, '2026-01-31', leg.id as string);

    expect(occurrence.payment).toMatchObject({ accountId: from.body.id, amount: '70' });
    expect(await transaction(leg.id as string)).toEqual({
      ...leg,
      recurringId: ruleId,
      occurrenceDate: '2026-01-31',
      updatedAt: expect.any(String),
    });
    expect(await checkInvariant(env.DB, { accountId: from.body.id })).toMatchObject({ ok: true });
  });

  it('keeps the automatic run from recording a matched next occurrence again', async () => {
    const ruleId = await createRule({ autoRecord: true });
    await matchDay(ruleId, '2026-01-31', await addTransaction());

    await recordDueRecurring(env, '2026-01-31');

    expect(await transactions()).toHaveLength(1);
    expect(await nextDate(ruleId)).toBe('2026-02-28');
  });
});
