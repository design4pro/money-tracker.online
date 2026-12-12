import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { TransactionDto, TransferSuggestionsDto } from '@mt/shared';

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

async function createAccount(client: Client, name: string) {
  const res = await client.json<{ id: string }>('/api/accounts', {
    body: { name, currencyCode: 'USD', initialBalance: '1000' },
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

const spend = () => record(alice, { accountId: wallet, type: 'expense' });
const receive = () => record(alice, { accountId: savings });

const dismiss = (expenseId: string, incomeId: string, client = alice) =>
  client.request('/api/transfers/suggestions/dismissals', { body: { expenseId, incomeId } });

const undo = (expenseId: string, incomeId: string, client = alice) =>
  client.request('/api/transfers/suggestions/dismissals', { method: 'DELETE', body: { expenseId, incomeId } });

/** The stored dismissals as `[expense, income]`; no route lists them. */
const dismissals = async () =>
  (
    await env.DB.prepare('SELECT expense_id, income_id FROM transfer_suggestion_dismissals').all<{
      expense_id: string;
      income_id: string;
    }>()
  ).results.map((row) => [row.expense_id, row.income_id]);

describe('POST /transfers/suggestions/dismissals', () => {
  it('answers 204 and remembers the pair once, however often it is sent', async () => {
    const sent = await spend();
    const received = await receive();

    expect((await dismiss(sent.id, received.id)).status).toBe(204);
    expect((await dismiss(sent.id, received.id)).status).toBe(204);

    expect(await dismissals()).toEqual([[sent.id, received.id]]);
  });

  it("answers 404 for an unknown row and for another user's, and remembers nothing", async () => {
    const sent = await spend();
    const received = await receive();
    const theirs = await createAccount(bob, 'Theirs');
    const theirExpense = await record(bob, { accountId: theirs, type: 'expense' });
    const theirIncome = await record(bob, { accountId: theirs });

    for (const [expenseId, incomeId] of [
      ['nope', received.id],
      [sent.id, 'nope'],
      [theirExpense.id, received.id],
      [sent.id, theirIncome.id],
    ] as const) {
      expect((await dismiss(expenseId, incomeId)).status).toBe(404);
    }
    expect((await dismiss(sent.id, received.id, bob)).status).toBe(404);
    expect(await dismissals()).toEqual([]);
  });

  it('answers 422 for anything but one expense and one income', async () => {
    const sent = await spend();
    const alsoSent = await spend();
    const received = await receive();
    const alsoReceived = await receive();

    for (const [expenseId, incomeId] of [
      [sent.id, alsoSent.id],
      [received.id, alsoReceived.id],
      [sent.id, sent.id],
      [received.id, sent.id],
    ] as const) {
      expect((await dismiss(expenseId, incomeId)).status).toBe(422);
    }
    expect(await dismissals()).toEqual([]);
  });
});

describe('DELETE /transfers/suggestions/dismissals', () => {
  it('answers 204 and forgets only that pair, however often it is sent', async () => {
    const sent = await spend();
    const received = await receive();
    const other = await receive();
    await dismiss(sent.id, received.id);
    await dismiss(sent.id, other.id);

    expect((await undo(sent.id, received.id)).status).toBe(204);
    expect((await undo(sent.id, received.id)).status).toBe(204);

    expect(await dismissals()).toEqual([[sent.id, other.id]]);
  });

  it("answers 204 for another user's pair and leaves it", async () => {
    const sent = await spend();
    const received = await receive();
    await dismiss(sent.id, received.id);

    expect((await undo(sent.id, received.id, bob)).status).toBe(204);

    expect(await dismissals()).toEqual([[sent.id, received.id]]);
  });
});

const recommended = async (transactionId: string) => {
  const res = await alice.json<TransactionDto[]>(`/api/transfers/recommendations?transactionId=${transactionId}`);
  expect(res.status).toBe(200);
  return res.body.map((row) => row.id).sort();
};

/** The scan of March as expense ids, each with the ids of its matches. */
const scanned = async () => {
  const res = await alice.json<TransferSuggestionsDto>('/api/transfers/suggestions?from=2026-03-01&to=2026-03-31');
  expect(res.status).toBe(200);
  expect(res.body.total).toBe(res.body.items.length);
  return Object.fromEntries(
    res.body.items.map((item) => [item.expense.id, item.matches.map((match) => match.transaction.id).sort()]),
  );
};

describe('a dismissed pair', () => {
  it('is recommended to neither side and is not in the scan, until the dismissal is undone', async () => {
    const sent = await spend();
    const alsoSent = await spend();
    const received = await receive();
    const other = await receive();
    const everyPair = {
      [sent.id]: [received.id, other.id].sort(),
      [alsoSent.id]: [received.id, other.id].sort(),
    };

    await dismiss(sent.id, received.id);

    expect(await recommended(sent.id)).toEqual([other.id]);
    expect(await recommended(received.id)).toEqual([alsoSent.id]);
    expect(await scanned()).toEqual({ ...everyPair, [sent.id]: [other.id] });

    await undo(sent.id, received.id);

    expect(await recommended(sent.id)).toEqual(everyPair[sent.id]);
    expect(await recommended(received.id)).toEqual([sent.id, alsoSent.id].sort());
    expect(await scanned()).toEqual(everyPair);
  });

  it('takes its expense out of the scan when it was the only match', async () => {
    const sent = await spend();
    const received = await receive();

    await dismiss(sent.id, received.id);

    expect(await scanned()).toEqual({});
  });

  it('leaves its place among the best matches to the next one', async () => {
    const sent = await spend();
    const incomes = [];
    for (let i = 0; i < 8; i++) incomes.push(await receive());
    const [first] = await recommended(sent.id);

    await dismiss(sent.id, first!);

    const after = await recommended(sent.id);
    expect(after).toHaveLength(7);
    expect(after).not.toContain(first);
    const matches = (await scanned())[sent.id]!;
    expect(matches).toHaveLength(4);
    expect(matches).not.toContain(first);
  });
});

const remove = async (id: string) => {
  expect((await alice.request(`/api/transactions/${id}/trash`, { method: 'POST' })).status).toBe(204);
  expect((await alice.request('/api/transactions/bulk-delete', { body: { ids: [id] } })).status).toBe(200);
};

describe('permanent deletes and account data', () => {
  it.each(['expense', 'income'] as const)('goes when its %s is permanently deleted', async (side) => {
    const sent = await spend();
    const received = await receive();
    const other = await receive();
    await dismiss(sent.id, received.id);
    const kept = await spend();
    await dismiss(kept.id, other.id);

    await remove(side === 'expense' ? sent.id : received.id);

    expect(await dismissals()).toEqual([[kept.id, other.id]]);
  });

  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const deleteAlice = async () => {
    const res = await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(res.status).toBeLessThan(300);
  };

  const restore = async (backup: unknown) => {
    alice = await signUp('alice@example.com');
    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);
  };

  it('is exported with the backup, removed with the account and restored with it', async () => {
    const sent = await spend();
    const received = await receive();
    await dismiss(sent.id, received.id);

    const backup = await backupOf(alice);
    expect(backup.data.transferSuggestionDismissals).toMatchObject([{ expenseId: sent.id, incomeId: received.id }]);
    expect((await backupOf(bob)).data.transferSuggestionDismissals).toEqual([]);

    await deleteAlice();
    expect(await dismissals()).toEqual([]);

    await restore(backup);
    expect(await dismissals()).toEqual([[sent.id, received.id]]);
    expect(await recommended(sent.id)).toEqual([]);
    expect((await backupOf(alice)).data.transferSuggestionDismissals).toEqual([
      { ...backup.data.transferSuggestionDismissals[0], userId: alice.userId },
    ]);
  });

  it('is none after restoring a backup from before dismissals existed', async () => {
    const sent = await spend();
    const received = await receive();
    const backup = await backupOf(alice);
    delete backup.data.transferSuggestionDismissals;
    await deleteAlice();

    await restore(backup);

    expect(await dismissals()).toEqual([]);
    expect(await recommended(sent.id)).toEqual([received.id]);
  });

  it('is left out of a restore when the backup does not have both of its transactions', async () => {
    const sent = await spend();
    const received = await receive();
    await dismiss(sent.id, received.id);
    const backup = await backupOf(alice);
    const [row] = backup.data.transferSuggestionDismissals;
    // Another user's transaction exists in the database, but the backup does not have it.
    const theirs = await record(bob, { accountId: await createAccount(bob, 'Theirs') });
    backup.data.transferSuggestionDismissals.push({ ...row, incomeId: theirs.id }, { ...row, expenseId: 'gone' });
    await deleteAlice();

    await restore(backup);

    expect(await dismissals()).toEqual([[sent.id, received.id]]);
  });
});
