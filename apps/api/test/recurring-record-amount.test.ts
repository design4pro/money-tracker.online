import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { RecurringPaymentDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { fetchWorker, finishChange, ORIGIN, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  accountId = await createAccount('USD');
});

async function createAccount(currencyCode: string): Promise<string> {
  const res = await alice.json('/api/accounts', { body: { name: currencyCode, currencyCode, initialBalance: '1000' } });
  expect(res.status).toBe(201);
  return res.body.id;
}

/** A monthly 40 "Power" from 31 Jan 2026. */
async function createRule(fields: Record<string, unknown> = {}): Promise<string> {
  const res = await alice.json('/api/recurring', {
    body: {
      name: 'Power',
      accountId,
      type: 'expense',
      amount: '40',
      unit: 'month',
      startDate: '2026-01-31',
      ...fields,
    },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

/** Stores USD to PLN quotes (as EUR crosses) and makes PLN the base currency, so a USD account is not in it. */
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

const endpoints = [
  ['POST /recurring/:id/record', (id: string) => `/api/recurring/${id}/record`],
  ['POST /recurring/:id/occurrences/:day/record', (id: string) => `/api/recurring/${id}/occurrences/2026-01-31/record`],
] as const;

/** A POST with `text` as its body, sent as it is. */
const send = (path: string, text: string | undefined) =>
  fetchWorker(`https://api.example.com${path}`, {
    method: 'POST',
    headers: { cookie: alice.cookie, origin: ORIGIN, 'content-type': 'application/json' },
    body: text,
  });

const transactions = async () =>
  (await alice.json<{ items: Record<string, unknown>[] }>('/api/transactions')).body.items;
const rule = async (id: string) =>
  (await alice.json<RecurringPaymentDto[]>('/api/recurring')).body.find((item) => item.id === id)!;

describe.each(endpoints)('%s with an amount', (_, path) => {
  it('records exactly that amount, priced at the occurrence day’s rate, and moves on as without one', async () => {
    const ruleId = await createRule();
    await useZloty([
      ['2026-01-30', '4'],
      ['2026-02-27', '5'],
    ]);

    const res = await alice.json(path(ruleId), { body: { amount: '123.45' } });

    expect(res.status).toBe(200);
    expect(await transactions()).toMatchObject([
      { amount: '123.45', refAmount: '493.8', occurrenceDate: '2026-01-31', recurringId: ruleId },
    ]);
    expect(await rule(ruleId)).toMatchObject({ amount: '40', nextDate: '2026-02-28', paymentCount: 1 });
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it.each(['0', '-5', 'ten', '', '12.345', 12, null])('refuses %j with a 422 and writes nothing', async (amount) => {
    const ruleId = await createRule();

    const res = await alice.json(path(ruleId), { body: { amount } });

    expect(res.status).toBe(422);
    expect(await transactions()).toEqual([]);
    expect(await rule(ruleId)).toMatchObject({ nextDate: '2026-01-31', paymentCount: 0 });
  });

  it.each([
    ['JPY', '1500', '1500.5'],
    ['KWD', '1.125', '1.1255'],
  ])('allows as many decimals as %s has', async (currencyCode, fits, tooFine) => {
    await env.DB.prepare("INSERT OR IGNORE INTO currencies (code, name, decimals) VALUES ('KWD', 'Dinar', 3)").run();
    accountId = await createAccount(currencyCode);
    const ruleId = await createRule();

    expect((await alice.json(path(ruleId), { body: { amount: tooFine } })).status).toBe(422);
    expect(await transactions()).toEqual([]);
    expect((await alice.json(path(ruleId), { body: { amount: fits } })).status).toBe(200);
    expect(await transactions()).toMatchObject([{ amount: fits }]);
  });

  it.each([undefined, '', '{}'])('records the rule’s amount with the body %j', async (text) => {
    const ruleId = await createRule();

    const res = await send(path(ruleId), text);

    expect(res.status).toBe(200);
    expect(await transactions()).toMatchObject([{ amount: '40' }]);
    expect(await rule(ruleId)).toMatchObject({ nextDate: '2026-02-28', paymentCount: 1 });
  });

  it('refuses a body that is not JSON with a 422 and writes nothing', async () => {
    const ruleId = await createRule();

    expect((await send(path(ruleId), 'amount=5')).status).toBe(422);
    expect(await transactions()).toEqual([]);
  });
});
