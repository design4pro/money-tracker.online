import { beforeEach, describe, expect, it } from 'vitest';

import type { OccurrencePageDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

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

    expect((await list(ruleId)).items[1]).toEqual({ day: '2026-01-31', status: 'not_paid', payment: null });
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
