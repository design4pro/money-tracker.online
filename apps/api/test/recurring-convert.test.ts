import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { OccurrencePageDto, RecurringPaymentDto } from '@mt/shared';

import worker from '../src/index';
import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { recordDueRecurring } from '../src/lib/recurring';
import { countingD1, ORIGIN, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  const account = await alice.json('/api/accounts', {
    body: { name: 'Card', currencyCode: 'PLN', initialBalance: '1000' },
  });
  accountId = account.body.id;
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A monthly 12.50 USD "Streaming" from 31 Jan 2026, paid from the PLN account. */
async function createRule(fields: Record<string, unknown> = {}): Promise<string> {
  const res = await alice.json('/api/recurring', {
    body: {
      name: 'Streaming',
      accountId,
      type: 'expense',
      amount: '12.5',
      currencyCode: 'USD',
      unit: 'month',
      startDate: '2026-01-31',
      ...fields,
    },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const storeUsd = (date: string, rate: string) =>
  storeRates(getDb(env.DB), 'test', [{ baseCode: 'USD', quoteCode: 'PLN', date, rate }]);

const transactions = async () =>
  (await alice.json<{ items: Record<string, unknown>[] }>('/api/transactions')).body.items;
const rule = async (id: string) =>
  (await alice.json<RecurringPaymentDto[]>('/api/recurring')).body.find((item) => item.id === id)!;

const endpoints = [
  ['POST /recurring/:id/record', (id: string) => `/api/recurring/${id}/record`],
  ['POST /recurring/:id/occurrences/:day/record', (id: string) => `/api/recurring/${id}/occurrences/2026-01-31/record`],
] as const;

describe.each(endpoints)('%s for a rule in another currency', (_, path) => {
  it('books the amount converted at the rate of the occurrence’s day', async () => {
    const ruleId = await createRule();
    await storeUsd('2026-01-30', '4');
    await storeUsd('2026-02-01', '5');

    expect((await alice.json(path(ruleId), { method: 'POST' })).status).toBe(200);

    expect(await transactions()).toMatchObject([{ amount: '50', currencyCode: 'PLN', occurrenceDate: '2026-01-31' }]);
    expect(await rule(ruleId)).toMatchObject({ amount: '12.5', currencyCode: 'USD', nextDate: '2026-02-28' });
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('is refused without a rate, and writes nothing', async () => {
    const ruleId = await createRule();

    const res = await alice.json(path(ruleId), { method: 'POST' });

    expect(res).toMatchObject({
      status: 422,
      body: { message: 'No exchange rate for USD on 2026-01-31; enter the amount to record' },
    });
    expect(await transactions()).toEqual([]);
    expect(await rule(ruleId)).toMatchObject({ nextDate: '2026-01-31', paymentCount: 0 });
  });

  it('books an entered amount as it is, in the account’s currency, with or without a rate', async () => {
    const ruleId = await createRule();

    expect((await alice.json(path(ruleId), { body: { amount: '51.23' } })).status).toBe(200);

    expect(await transactions()).toMatchObject([{ amount: '51.23', currencyCode: 'PLN' }]);
  });
});

describe('the daily run for a rule in another currency', () => {
  it('waits without a rate, records the other rules, and records it once a rate is stored', async () => {
    const waiting = await createRule({ autoRecord: true });
    const other = await createRule({ name: 'Rent', amount: '100', currencyCode: 'PLN', autoRecord: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await recordDueRecurring(env, '2026-01-31')).toBe(1);

    expect(await transactions()).toMatchObject([{ recurringId: other, amount: '100' }]);
    expect(await rule(waiting)).toMatchObject({ nextDate: '2026-01-31', paymentCount: 0 });
    expect(warn).toHaveBeenCalledWith(`recurring ${waiting}: no rate for USD on 2026-01-31`);

    await storeUsd('2026-01-31', '4');
    await storeUsd('2026-02-05', '5');

    expect(await recordDueRecurring(env, '2026-02-10')).toBe(1);
    expect((await transactions()).find((item) => item.recurringId === waiting)).toMatchObject({
      amount: '50',
      occurrenceDate: '2026-01-31',
    });
    expect(await rule(waiting)).toMatchObject({ nextDate: '2026-02-28' });
  });

  it('does not skip over a day without a rate to record later ones', async () => {
    const ruleId = await createRule({ autoRecord: true });
    await storeUsd('2026-02-01', '4');
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await recordDueRecurring(env, '2026-03-31')).toBe(0);

    expect(await transactions()).toEqual([]);
    expect(await rule(ruleId)).toMatchObject({ nextDate: '2026-01-31' });
  });

  it('moves past an occurrence that already has its transaction, rate or not', async () => {
    const ruleId = await createRule({ autoRecord: true });
    expect((await alice.json(`/api/recurring/${ruleId}/record`, { body: { amount: '50' } })).status).toBe(200);
    // As after a run that died between the insert and the move.
    await env.DB.prepare('UPDATE recurring_payments SET next_date = ? WHERE id = ?').bind('2026-01-31', ruleId).run();

    expect(await recordDueRecurring(env, '2026-01-31')).toBe(0);

    expect(await transactions()).toHaveLength(1);
    expect(await rule(ruleId)).toMatchObject({ nextDate: '2026-02-28' });
  });
});

const occurrences = async (ruleId: string) =>
  (await alice.json<OccurrencePageDto>(`/api/recurring/${ruleId}/occurrences`)).body.items;

describe('the expected amount of an occurrence', () => {
  /** Three occurrences, newest first: next (31 Mar), 28 Feb and 31 Jan, with no rate on or before January's. */
  async function ruleWithHistory(fields: Record<string, unknown> = {}): Promise<string> {
    const ruleId = await createRule(fields);
    for (let i = 0; i < 2; i += 1) {
      expect((await alice.json(`/api/recurring/${ruleId}/skip`, { method: 'POST' })).status).toBe(200);
    }
    return ruleId;
  }

  it('is what recording without an amount books, and null on a day without a rate', async () => {
    const ruleId = await ruleWithHistory();
    await storeUsd('2026-02-01', '4.0001');
    await storeUsd('2026-03-01', '5');

    expect(await occurrences(ruleId)).toMatchObject([
      { day: '2026-03-31', expected: { amount: '62.5', currencyCode: 'PLN' } },
      { day: '2026-02-28', expected: { amount: '50', currencyCode: 'PLN' } },
      { day: '2026-01-31', expected: null },
    ]);

    const recorded = await alice.json(`/api/recurring/${ruleId}/occurrences/2026-02-28/record`, { method: 'POST' });

    expect(recorded.body.occurrence).toMatchObject({ payment: { amount: '50', currencyCode: 'PLN' }, expected: null });
    expect(await occurrences(ruleId)).toMatchObject([
      { day: '2026-03-31', expected: { amount: '62.5' } },
      { day: '2026-02-28', status: 'paid', expected: null },
      { day: '2026-01-31', expected: null },
    ]);
  });

  it('comes back when the occurrence is unmatched', async () => {
    const ruleId = await createRule();
    await storeUsd('2026-01-31', '4');
    await alice.json(`/api/recurring/${ruleId}/occurrences/2026-01-31/record`, { method: 'POST' });

    const res = await alice.json(`/api/recurring/${ruleId}/occurrences/2026-01-31/unmatch`, { method: 'POST' });

    expect(res.body.occurrence).toMatchObject({ expected: { amount: '50', currencyCode: 'PLN' } });
  });

  it('is the rule’s amount for a rule in the account’s currency', async () => {
    const ruleId = await createRule({ currencyCode: undefined });

    expect(await occurrences(ruleId)).toMatchObject([{ expected: { amount: '12.5', currencyCode: 'PLN' } }]);
  });

  it('reads the rates once, however many occurrences are listed', async () => {
    const ruleId = await ruleWithHistory();
    await storeUsd('2026-01-01', '4');
    const real = env.DB;
    const queries: string[] = [];
    const { d1 } = countingD1(real);
    const spied = new Proxy(d1, {
      get(target, prop) {
        if (prop !== 'prepare') return Reflect.get(target, prop);
        return (sql: string) => {
          queries.push(sql);
          return target.prepare(sql);
        };
      },
    });

    const ctx = createExecutionContext();
    const request = new Request(`https://api.example.com/api/recurring/${ruleId}/occurrences`, {
      headers: { cookie: alice.cookie, origin: ORIGIN },
    });
    const res = await worker.fetch(request, { ...env, DB: spied } as never, ctx);
    await waitOnExecutionContext(ctx);

    expect(((await res.json()) as OccurrencePageDto).items).toHaveLength(3);
    expect(queries.filter((sql) => sql.includes('exchange_rates'))).toHaveLength(1);
  });
});
