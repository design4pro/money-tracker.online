import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RecurringPaymentDto } from '@mt/shared';

import { recordDueRecurring } from '../src/lib/recurring';
import { finishChange, resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

const createAccount = async (currencyCode: string): Promise<string> => {
  const res = await alice.json('/api/accounts', { body: { name: currencyCode, currencyCode, initialBalance: '100' } });
  expect(res.status).toBe(201);
  return res.body.id;
};

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  accountId = await createAccount('USD');
});

/** A monthly 40 "Power" bill from 31 Jan 2026. */
async function createRule(fields: Record<string, unknown> = {}): Promise<string> {
  const res = await alice.json('/api/recurring', {
    body: {
      name: 'Power',
      accountId,
      type: 'expense',
      kind: 'bill',
      amount: '40',
      unit: 'month',
      startDate: '2026-01-31',
      ...fields,
    },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const record = (id: string, body?: unknown) => alice.json(`/api/recurring/${id}/record`, { method: 'POST', body });
const transactions = async () =>
  (await alice.json<{ items: Record<string, unknown>[] }>('/api/transactions')).body.items;
const rule = async (id: string) =>
  (await alice.json<RecurringPaymentDto[]>('/api/recurring')).body.find((item) => item.id === id)!;

/** What a run that died between the insert and the cursor move leaves behind: a paid occurrence that is still next. */
async function leaveNextOccurrencePaid(id: string): Promise<void> {
  expect((await record(id)).body).toEqual({ recorded: 1 });
  await env.DB.prepare("UPDATE recurring_payments SET next_date = '2026-01-31' WHERE id = ?").bind(id).run();
}

describe('recording when the next occurrence already has its transaction', () => {
  it('books nothing for an entered amount, and moves the rule to the occurrence after', async () => {
    const id = await createRule();
    await leaveNextOccurrencePaid(id);

    const res = await record(id, { amount: '55' });

    expect(res).toMatchObject({ status: 200, body: { recorded: 0 } });
    expect(await transactions()).toMatchObject([{ amount: '40', occurrenceDate: '2026-01-31' }]);
    expect(await rule(id)).toMatchObject({ nextDate: '2026-02-28', paymentCount: 1 });
  });

  it('refuses it by its day with an entered amount, and moves the rule to the occurrence after', async () => {
    const id = await createRule();
    await leaveNextOccurrencePaid(id);

    const res = await alice.json(`/api/recurring/${id}/occurrences/2026-01-31/record`, { body: { amount: '55' } });

    expect(res.status).toBe(409);
    expect(await transactions()).toMatchObject([{ amount: '40' }]);
    expect(await rule(id)).toMatchObject({ nextDate: '2026-02-28', paymentCount: 1 });
  });

  it('still records the occurrence after when no amount is entered', async () => {
    const id = await createRule();
    await leaveNextOccurrencePaid(id);

    expect((await record(id)).body).toEqual({ recorded: 1 });
    expect(await rule(id)).toMatchObject({ nextDate: '2026-03-31', paymentCount: 2 });
  });
});

describe('recording with no stored exchange rate', () => {
  it('does not ask for a refAmount, which the endpoint does not take', async () => {
    expect((await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } })).status).toBe(202);
    await finishChange(alice.userId);
    const id = await createRule();

    const res = await record(id, { amount: '55' });

    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).not.toContain('refAmount');
    expect(await transactions()).toEqual([]);
  });
});

describe('a rule patched while the daily job runs', () => {
  it.each([
    ['made variable', { autoRecord: false, variableAmount: true }],
    ['no longer automatic', { autoRecord: false }],
    ['paused', { status: 'paused' }],
  ])('books nothing for a rule that was %s after the job picked it', async (_, patch) => {
    const id = await createRule({ autoRecord: true });
    // The patch lands between the job reading its due rules and the ledger writer recording this one.
    const patchedMidRun = {
      ...env,
      LEDGER: {
        getByName: (userId: string) => ({
          recordRecurring: async (ruleId: string, opts: { limit: number }) => {
            expect((await alice.json(`/api/recurring/${ruleId}`, { method: 'PATCH', body: patch })).status).toBe(200);
            return env.LEDGER.getByName(userId).recordRecurring(ruleId, opts);
          },
        }),
      },
    } as unknown as typeof env;

    expect(await recordDueRecurring(patchedMidRun, '2026-01-31')).toBe(0);

    expect(await transactions()).toEqual([]);
    expect(await rule(id)).toMatchObject({ nextDate: '2026-01-31', paymentCount: 0 });
  });

  it('leaves a manual record of a variable, paused rule alone', async () => {
    const id = await createRule({ variableAmount: true });
    await alice.json(`/api/recurring/${id}`, { method: 'PATCH', body: { status: 'paused' } });

    expect((await record(id, { amount: '55' })).body).toEqual({ recorded: 1 });
  });
});
