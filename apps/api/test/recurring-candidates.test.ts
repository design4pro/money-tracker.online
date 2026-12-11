import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RecurringCandidateDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { loadRecurringCandidates } from '../src/lib/recurring-candidates';
import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let accountId: string;

const createAccount = async (client: Client, name = 'Wallet'): Promise<string> => {
  const res = await client.json('/api/accounts', { body: { name, currencyCode: 'USD', initialBalance: '1000' } });
  expect(res.status).toBe(201);
  return res.body.id;
};

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  accountId = await createAccount(alice);
  // Signed up on the real clock; from here on "today" is 15 June 2026.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

const MONTHLY = ['2026-02-10', '2026-03-10', '2026-04-10', '2026-05-10'];

/** A 15.99 USD "Netflix" expense of Wallet on `day`, unless `body` says otherwise. */
async function addTransaction(day: string, body: Record<string, unknown> = {}, client: Client = alice) {
  const res = await client.json('/api/transactions', {
    body: { accountId, type: 'expense', amount: '15.99', note: 'Netflix', time: `${day}T09:00:00.000Z`, ...body },
  });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

async function addMonthly(body: Record<string, unknown> = {}, client: Client = alice) {
  const ids: string[] = [];
  for (const day of MONTHLY) ids.push(await addTransaction(day, body, client));
  return ids;
}

async function candidates(client: Client = alice): Promise<RecurringCandidateDto[]> {
  const res = await client.json<RecurringCandidateDto[]>('/api/recurring/candidates');
  expect(res.status).toBe(200);
  return res.body;
}

describe('GET /recurring/candidates', () => {
  it('suggests a monthly note on one account, with every field', async () => {
    const ids = await addMonthly();

    expect(await candidates()).toEqual([
      {
        signature: `netflix|${accountId}|USD|expense`,
        name: 'Netflix',
        type: 'expense',
        accountId,
        currencyCode: 'USD',
        amount: '15.99',
        unit: 'month',
        interval: 1,
        startDate: '2026-06-10',
        categoryId: null,
        occurrenceCount: 4,
        lastDate: '2026-05-10',
        confidence: 'medium',
        transactionIds: ids.reverse(),
      },
    ]);
  });

  it("never shows another user's transactions", async () => {
    const bob = await signUp('bob@example.com');
    await addMonthly({ accountId: await createAccount(bob) }, bob);

    expect(await candidates()).toEqual([]);
    expect(await candidates(bob)).toHaveLength(1);
  });

  it('answers the most confident first', async () => {
    await addMonthly({ note: 'Gym' });
    for (const day of ['2025-12-10', '2026-01-10', ...MONTHLY]) await addTransaction(day);

    expect((await candidates()).map((c) => c.name)).toEqual(['Netflix', 'Gym']);
  });
});

const createRule = (body: Record<string, unknown> = {}) =>
  alice.json<{ id: string }>('/api/recurring', {
    body: {
      name: 'Netflix',
      accountId,
      type: 'expense',
      amount: '15.99',
      unit: 'month',
      startDate: '2026-06-10',
      ...body,
    },
  });

describe('which transactions detection reads', () => {
  /** The occurrences counted for the one candidate left after adding `extra` to the four monthly ones. */
  const countedWith = async (extra: () => Promise<unknown>) => {
    await addMonthly();
    await extra();
    const found = await candidates();
    expect(found).toHaveLength(1);
    return found[0]!.occurrenceCount;
  };
  const trash = async (id: string) =>
    expect((await alice.request(`/api/transactions/${id}/trash`, { method: 'POST' })).status).toBe(204);

  it('leaves out a planned one', async () => {
    expect(await countedWith(() => addTransaction('2026-06-10', { isPlanned: true }))).toBe(4);
  });

  it('leaves out a trashed one', async () => {
    expect(await countedWith(async () => trash(await addTransaction('2026-06-10')))).toBe(4);
  });

  it('leaves out one that pays an occurrence', async () => {
    const paying = async () => {
      const rule = await createRule({ name: 'Rent', startDate: '2026-06-10' });
      const id = await addTransaction('2026-06-10');
      const matched = await alice.json(`/api/recurring/${rule.body.id}/occurrences/2026-06-10/match`, {
        body: { transactionId: id },
      });
      expect(matched.status).toBe(200);
    };
    expect(await countedWith(paying)).toBe(4);
  });

  it('leaves out the legs of a transfer', async () => {
    const other = await createAccount(alice, 'Savings');
    for (const day of MONTHLY) {
      const res = await alice.json('/api/transfers', {
        body: {
          fromAccountId: accountId,
          toAccountId: other,
          fromAmount: '50',
          toAmount: '50',
          note: 'Savings plan',
          time: `${day}T09:00:00.000Z`,
        },
      });
      expect(res.status).toBe(201);
    }
    expect(await candidates()).toEqual([]);
  });

  it('leaves out ones with an empty or blank note', async () => {
    await addMonthly({ note: null });
    await addMonthly({ note: '   ' });
    expect(await candidates()).toEqual([]);
  });

  it('reaches back 12 months and no further', async () => {
    // Monthly from 15 June 2025, 12 months ago to the day, and one payment the month before that.
    const days = ['05', '06', '07', '08', '09', '10', '11', '12'].map((month) => `2025-${month}-15`);
    for (const day of days) await addTransaction(day);
    for (const day of ['2026-01-15', '2026-02-15', '2026-03-15']) await addTransaction(day);

    // June 2025 to March 2026: May 2025 is not read.
    expect((await candidates())[0]!.occurrenceCount).toBe(10);
  });

  it('reads only the newest rows up to its bound', async () => {
    const ids = await addMonthly();
    // Newer than the rest and not qualifying, so it takes none of the three places.
    await addTransaction('2026-06-01', { note: null });

    const [found] = await loadRecurringCandidates(getDb(env.DB), alice.userId, '2026-06-15', 3);

    expect(found!.transactionIds).toEqual(ids.slice(1).reverse());
  });
});

describe('a candidate a recurring payment already covers', () => {
  it('is hidden by a rule named alike on the same account and type', async () => {
    await addMonthly();
    expect((await createRule({ name: 'Netflix Premium' })).status).toBe(201);

    expect(await candidates()).toEqual([]);
  });

  it.each([
    ['on another account', async () => ({ accountId: await createAccount(alice, 'Card') })],
    ['of the other type', async () => ({ type: 'income' })],
  ])('is still suggested next to a rule %s', async (_, fields) => {
    await addMonthly();
    expect((await createRule(await fields())).status).toBe(201);

    expect(await candidates()).toHaveLength(1);
  });
});

const dismiss = (signature: string, client: Client = alice) =>
  client.request('/api/recurring/candidates/dismiss', { body: { signature } });

describe('POST /recurring/candidates/dismiss', () => {
  it('answers 204 each time and keeps the candidate away, also after a new matching transaction', async () => {
    await addMonthly();
    const [{ signature }] = (await candidates()) as [RecurringCandidateDto];

    expect((await dismiss(signature)).status).toBe(204);
    expect((await dismiss(signature)).status).toBe(204);
    expect(await candidates()).toEqual([]);

    await addTransaction('2026-06-10');
    expect(await candidates()).toEqual([]);
  });

  it("does not hide another user's candidate", async () => {
    const bob = await signUp('bob@example.com');
    await addMonthly();
    const [{ signature }] = (await candidates()) as [RecurringCandidateDto];

    expect((await dismiss(signature, bob)).status).toBe(204);

    expect(await candidates()).toHaveLength(1);
  });

  it('422 without a signature', async () => {
    expect((await dismiss('')).status).toBe(422);
  });
});

describe('POST /recurring with candidateSignature', () => {
  const resolutions = async () =>
    (await env.DB.prepare('SELECT user_id, signature, resolution FROM recurring_candidate_resolutions').all()).results;
  /** A rule named unlike the candidate, so only the stored resolution can hide it. */
  const accept = (signature: string, body: Record<string, unknown> = {}) =>
    createRule({ name: 'Films', candidateSignature: signature, ...body });

  it('creates the rule and keeps the candidate away, also after a new matching transaction', async () => {
    await addMonthly();
    const [{ signature }] = (await candidates()) as [RecurringCandidateDto];

    const created = await accept(signature);

    expect(created).toMatchObject({ status: 201, body: { name: 'Films', nextDate: '2026-06-10' } });
    expect((await alice.json('/api/recurring')).body).toHaveLength(1);
    expect(await resolutions()).toEqual([{ user_id: alice.userId, signature, resolution: 'accepted' }]);
    await addTransaction('2026-06-10');
    expect(await candidates()).toEqual([]);
  });

  it('records a candidate dismissed before as accepted', async () => {
    await addMonthly();
    const [{ signature }] = (await candidates()) as [RecurringCandidateDto];
    await dismiss(signature);

    expect((await accept(signature)).status).toBe(201);

    expect(await resolutions()).toMatchObject([{ resolution: 'accepted' }]);
  });

  it.each([
    ['an invalid body', { amount: '0' }],
    ['an unknown currency', { currencyCode: 'NOPE' }],
  ])('stores no resolution for a create refused with 422 for %s', async (_, body) => {
    await addMonthly();
    const [{ signature }] = (await candidates()) as [RecurringCandidateDto];

    expect((await accept(signature, body)).status).toBe(422);

    expect(await resolutions()).toEqual([]);
    expect(await candidates()).toHaveLength(1);
  });
});
