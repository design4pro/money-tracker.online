import { beforeEach, describe, expect, it } from 'vitest';

import type { TransactionDto, TransactionPageDto, TransferSuggestionsDto } from '@mt/shared';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;
let wallet: string;
let savings: string;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
  wallet = await createAccount(alice, 'Wallet');
  savings = await createAccount(alice, 'Savings');
});

async function createAccount(client: Client, name: string, currencyCode = 'USD') {
  const res = await client.json<{ id: string }>('/api/accounts', {
    body: { name, currencyCode, initialBalance: '1000' },
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

const record = async (client: Client, body: Record<string, unknown>) => {
  const res = await client.json<TransactionDto>('/api/transactions', {
    body: { type: 'income', amount: '100', refAmount: '100', time: '2026-03-15T12:00:00.000Z', ...body },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const spend = (body: Record<string, unknown> = {}) => record(alice, { accountId: wallet, type: 'expense', ...body });
const receive = (body: Record<string, unknown> = {}) => record(alice, { accountId: savings, ...body });

const MARCH = 'from=2026-03-01&to=2026-03-31';

const scan = async (query = MARCH, client = alice) => {
  const res = await client.json<TransferSuggestionsDto>(`/api/transfers/suggestions?${query}`);
  expect(res.status).toBe(200);
  return res.body;
};

/** The scan as ids and scores. */
const pairs = async (query = MARCH) =>
  (await scan(query)).items.map(({ expense, matches }) => ({
    expense: expense.id,
    matches: matches.map(({ transaction, confidence }) => [transaction.id, confidence]),
  }));

const scannedExpenses = async (query = MARCH) => (await pairs(query)).map((item) => item.expense);

describe('GET /transfers/suggestions', () => {
  it('answers each expense with its matches, as the transaction list shows both', async () => {
    const tag = await alice.json<{ id: string }>('/api/tags', { body: { name: 'Moved', color: '#112233' } });
    expect(tag.status).toBe(201);
    const sent = await spend({ note: 'to savings' });
    const received = await receive({ tagIds: [tag.body.id] });
    const listed = (await alice.json<TransactionPageDto>('/api/transactions')).body.items;
    const row = (id: string) => listed.find((item) => item.id === id);

    expect(await scan()).toEqual({
      total: 1,
      items: [{ expense: row(sent.id), matches: [{ transaction: row(received.id), confidence: 100 }] }],
    });
  });

  it('keeps a pair scoring 50 and drops one scoring less', async () => {
    const sent = await spend();
    // 10% off on the same day: nothing for the amount, 30 for the date, 20 for the currency.
    const atTheBar = await receive({ refAmount: '90' });
    // A day further on, 48.
    await receive({ refAmount: '90', time: '2026-03-16T12:00:00.000Z' });
    // Nothing matches this one well enough, so it is not listed.
    await spend({ refAmount: '500' });
    await receive({ refAmount: '550', time: '2026-03-16T12:00:00.000Z' });

    expect(await pairs()).toEqual([{ expense: sent.id, matches: [[atTheBar.id, 50]] }]);
    expect((await scan()).total).toBe(1);
  });

  it('answers at most 4 matches per expense, best first', async () => {
    const euros = await createAccount(alice, 'Euros', 'EUR');
    const sent = await spend();
    const fourDays = await receive({ time: '2026-03-19T12:00:00.000Z' });
    const otherCurrency = await receive({ accountId: euros });
    const exact = await receive();
    const oneDay = await receive({ time: '2026-03-16T12:00:00.000Z' });
    const fiveOff = await receive({ refAmount: '105' });

    expect(await pairs()).toEqual([
      {
        expense: sent.id,
        matches: [
          [exact.id, 100],
          [oneDay.id, 98],
          [fourDays.id, 91],
          [otherCurrency.id, 80],
        ],
      },
    ]);
    expect(fiveOff.refAmount).toBe('105');
  });

  it('lists expenses newest first and pages them, with the same total on every page', async () => {
    const first = await spend({ time: '2026-03-05T12:00:00.000Z' });
    const second = await spend({ time: '2026-03-10T12:00:00.000Z' });
    const third = await spend({ time: '2026-03-20T12:00:00.000Z' });
    await receive({ time: '2026-03-07T12:00:00.000Z' });
    await receive({ time: '2026-03-20T12:00:00.000Z' });
    const page = async (query: string) => {
      const body = await scan(`${MARCH}&${query}`);
      return [body.total, body.items.map((item) => item.expense.id)];
    };

    expect(await scannedExpenses()).toEqual([third.id, second.id, first.id]);
    expect(await page('limit=2')).toEqual([3, [third.id, second.id]]);
    expect(await page('limit=2&offset=2')).toEqual([3, [first.id]]);
    expect(await page('offset=3')).toEqual([3, []]);
  });

  it('matches an income up to 14 days outside the range, and never lists an expense outside it', async () => {
    const onFirstDay = await spend({ time: '2026-03-01T00:00:00.000Z', refAmount: '100' });
    const onLastDay = await spend({ time: '2026-03-31T23:59:59.999Z', refAmount: '200' });
    const before = await receive({ time: '2026-02-15T00:00:00.000Z', refAmount: '100' });
    const after = await receive({ time: '2026-04-14T23:59:59.999Z', refAmount: '200' });
    // Each of these pairs well with an income, from just outside the range.
    await spend({ time: '2026-02-28T23:59:59.999Z', refAmount: '100' });
    await spend({ time: '2026-04-01T00:00:00.000Z', refAmount: '200' });

    expect(await pairs()).toEqual([
      { expense: onLastDay.id, matches: [[after.id, 70]] },
      { expense: onFirstDay.id, matches: [[before.id, 70]] },
    ]);
  });

  it('leaves out every row that could not be linked', async () => {
    const sent = await spend();
    const match = await receive();

    await record(alice, { accountId: wallet });
    await receive({ isPlanned: true });
    await spend({ isPlanned: true });
    for (const row of [await receive(), await spend()]) {
      expect((await alice.request(`/api/transactions/${row.id}/trash`, { method: 'POST' })).status).toBe(204);
    }
    for (const row of [await receive(), await spend()]) {
      const res = await alice.json(`/api/transactions/${row.id}/splits`, {
        method: 'PUT',
        body: { splits: [{ amount: '60' }, { amount: '40' }] },
      });
      expect(res.status).toBe(200);
    }
    const transfer = await alice.json('/api/transfers', {
      body: {
        fromAccountId: wallet,
        toAccountId: savings,
        fromAmount: '100',
        toAmount: '100',
        refAmount: '100',
        time: '2026-03-15T12:00:00.000Z',
      },
    });
    expect(transfer.status).toBe(201);

    expect(await pairs()).toEqual([{ expense: sent.id, matches: [[match.id, 100]] }]);
    const linked = await alice.json('/api/transfers/link', { body: { expenseId: sent.id, incomeId: match.id } });
    expect(linked.status).toBe(200);
    expect(await scan()).toEqual({ total: 0, items: [] });
  });

  it("never shows another user's rows", async () => {
    const sent = await spend();
    await record(bob, { accountId: await createAccount(bob, 'Bob') });

    expect(await scan()).toEqual({ total: 0, items: [] });
    const received = await receive();
    expect(await pairs()).toEqual([{ expense: sent.id, matches: [[received.id, 100]] }]);
    expect(await scan(MARCH, bob)).toEqual({ total: 0, items: [] });
  });

  it('refuses a range over 366 days, one that ends before it starts and a day that is not one', async () => {
    const status = async (query: string) => (await alice.json(`/api/transfers/suggestions?${query}`)).status;

    // 366 days apart: the leap year 2028 from end to end, and one day more.
    expect(await status('from=2028-01-01&to=2029-01-01')).toBe(200);
    expect(await status('from=2028-01-01&to=2029-01-02')).toBe(422);
    expect(await status('from=2026-03-02&to=2026-03-01')).toBe(422);
    expect(await status('from=2026-02-30&to=2026-03-01')).toBe(422);
    expect(await status('from=2020-01-01')).toBe(422);
  });

  it('scans the last 90 days when no range is given', async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const today = await spend({ time: daysAgo(0), refAmount: '100' });
    const oldest = await spend({ time: daysAgo(89), refAmount: '200' });
    await spend({ time: daysAgo(90), refAmount: '300' });
    for (const [days, refAmount] of [
      [0, '100'],
      [89, '200'],
      [90, '300'],
    ] as const) {
      await receive({ time: daysAgo(days), refAmount });
    }

    expect(await scannedExpenses('')).toEqual([today.id, oldest.id]);
  });

  it('takes one end of the range and defaults the other', async () => {
    const sent = await spend();
    await receive();

    // 90 days ending on the given day.
    expect(await scannedExpenses('to=2026-06-12')).toEqual([sent.id]);
    expect(await scannedExpenses('to=2026-06-13')).toEqual([]);
    // From the given day to today.
    const recent = new Date(Date.now() - 86_400_000).toISOString();
    const lately = await spend({ time: recent, refAmount: '700' });
    await receive({ time: recent, refAmount: '700' });
    expect(await scannedExpenses(`from=${recent.slice(0, 10)}`)).toEqual([lately.id]);
  });
});
