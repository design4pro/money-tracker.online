import Big from 'big.js';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  abortUnless,
  adjustBalance,
  applyRevalue,
  checkInvariant,
  ConcurrencyError,
  createTransaction,
  ConflictError,
  createTransfer,
  importTransactions,
  isBatchAbort,
  MAX_IMPORT_ROWS,
  whenVersionsHold,
  deleteTrashedTransactions,
  deleteTrashedTransfer,
  ledgerStats,
  linkTransfer,
  NotFoundError,
  purgeTrash,
  resolveTransferAmounts,
  setTransferTrashed,
  restoreTransaction,
  restoreTransactions,
  setTransactionLabels,
  trashTransaction,
  trashTransactions,
  updateTransaction,
  updateTransfer,
  usersWithExpiredTrash,
  ValidationError,
  withCasSet,
} from '../src';

const db = env.DB;
const USER = 'u1';
const day = (d: string) => new Date(`${d}T12:00:00.000Z`);

async function seedAccount(
  id: string,
  p: { currency?: string; initial?: string; refInitial?: string; user?: string } = {},
) {
  const initial = p.initial ?? '100';
  const refInitial = p.refInitial ?? initial;
  await db
    .prepare(
      `INSERT INTO accounts (id, user_id, name, currency_code, initial_balance, ref_initial_balance,
                             current_balance, ref_current_balance)
       VALUES (?, ?, 'acc', ?, ?, ?, ?, ?)`,
    )
    .bind(id, p.user ?? USER, p.currency ?? 'USD', initial, refInitial, initial, refInitial)
    .run();
}
const account = (id: string) =>
  db
    .prepare('SELECT current_balance c, ref_current_balance r, version v FROM accounts WHERE id = ?')
    .bind(id)
    .first<{ c: string; r: string; v: number }>();
const history = async (id: string) =>
  (
    await db
      .prepare('SELECT date, amount FROM balances WHERE account_id = ? ORDER BY date')
      .bind(id)
      .all<{ date: string; amount: string }>()
  ).results;
const buy = (accountId: string, amount: string, when = day('2026-01-10'), extra = {}) =>
  createTransaction(db, { userId: USER, accountId, type: 'expense', amount, refAmount: amount, time: when, ...extra });

beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM transaction_groups'),
    db.prepare('DELETE FROM balances'),
    db.prepare('DELETE FROM transactions'),
    db.prepare('DELETE FROM payees'),
    db.prepare('DELETE FROM tags'),
    db.prepare('DELETE FROM accounts'),
    db.prepare('DELETE FROM currencies'),
  ]);
  await db.batch([db.prepare("INSERT INTO currencies (code, name) VALUES ('USD', 'US Dollar'), ('PLN', 'Zloty')")]);
  ledgerStats.attempts = 0;
  ledgerStats.writes = 0;
});

describe('createTransaction', () => {
  it('moves both balances and writes a signed history', async () => {
    await seedAccount('a');
    await buy('a', '30.5', day('2026-01-10'));
    await createTransaction(db, {
      userId: USER,
      accountId: 'a',
      type: 'income',
      amount: '10',
      refAmount: '10',
      time: day('2026-01-12'),
    });
    expect(await account('a')).toMatchObject({ c: '79.5', r: '79.5', v: 2 });
    expect(await history('a')).toEqual([
      { date: '2026-01-10', amount: '69.5' },
      { date: '2026-01-12', amount: '79.5' },
    ]);
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
  });

  it('keeps base-currency mirrors separate from native amounts', async () => {
    await seedAccount('a', { currency: 'PLN', initial: '1000', refInitial: '250' });
    await createTransaction(db, {
      userId: USER,
      accountId: 'a',
      type: 'expense',
      amount: '400',
      refAmount: '100',
      time: day('2026-01-10'),
    });
    expect(await account('a')).toMatchObject({ c: '600', r: '150' });
    const tx = await db.prepare('SELECT currency_code c FROM transactions').first<{ c: string }>();
    expect(tx!.c).toBe('PLN');
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
  });

  it('does not move the balance for a planned row', async () => {
    await seedAccount('a');
    await buy('a', '500', day('2026-01-10'), { isPlanned: true });
    expect(await account('a')).toMatchObject({ c: '100', r: '100' });
    expect(await history('a')).toEqual([]);
  });

  it('keeps 18-digit decimals exact', async () => {
    await seedAccount('a', { initial: '0.000000000000000001' });
    await createTransaction(db, {
      userId: USER,
      accountId: 'a',
      type: 'income',
      amount: '123456789012345678.000000000000000002',
      refAmount: '123456789012345678.000000000000000002',
      time: day('2026-01-10'),
    });
    expect((await account('a'))!.c).toBe('123456789012345678.000000000000000003');
  });

  it('rejects zero, negative and malformed amounts', async () => {
    await seedAccount('a');
    for (const amount of ['0', '-5', 'abc', '1e3']) {
      await expect(buy('a', amount)).rejects.toThrow(ValidationError);
    }
    expect(await account('a')).toMatchObject({ c: '100', v: 0 });
  });

  it("refuses another user's account", async () => {
    await seedAccount('a', { user: 'someone-else' });
    await expect(buy('a', '5')).rejects.toThrow(NotFoundError);
  });
});

describe('trash and restore', () => {
  it('round-trips and rewrites the history', async () => {
    await seedAccount('a');
    const id = await buy('a', '40');
    await trashTransaction(db, { userId: USER, id });
    expect(await account('a')).toMatchObject({ c: '100', r: '100' });
    expect(await history('a')).toEqual([]);
    await trashTransaction(db, { userId: USER, id }); // idempotent
    expect((await account('a'))!.c).toBe('100');
    await restoreTransaction(db, { userId: USER, id });
    expect(await account('a')).toMatchObject({ c: '60', r: '60' });
    expect(await history('a')).toEqual([{ date: '2026-01-10', amount: '60' }]);
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
  });

  it('does not touch the balance when a planned row is trashed', async () => {
    await seedAccount('a');
    const id = await buy('a', '40', day('2026-01-10'), { isPlanned: true });
    await trashTransaction(db, { userId: USER, id });
    await restoreTransaction(db, { userId: USER, id });
    expect((await account('a'))!.c).toBe('100');
  });
});

describe('updateTransaction', () => {
  it('moves the balance by the difference and rewrites the history', async () => {
    await seedAccount('a');
    const id = await buy('a', '40', day('2026-01-10'));
    await updateTransaction(db, { userId: USER, id, amount: '25.5', refAmount: '25.5', time: day('2026-01-15') });
    expect(await account('a')).toMatchObject({ c: '74.5', r: '74.5' });
    expect(await history('a')).toEqual([{ date: '2026-01-15', amount: '74.5' }]);
    await updateTransaction(db, { userId: USER, id, type: 'income' });
    expect((await account('a'))!.c).toBe('125.5');
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
  });

  it('refuses to make a real transaction planned again and leaves balance and row untouched', async () => {
    await seedAccount('a');
    const id = await buy('a', '40', day('2026-01-10'));
    await expect(updateTransaction(db, { userId: USER, id, isPlanned: true, note: 'x' })).rejects.toMatchObject({
      name: 'PlannedFlipError',
    });
    expect((await account('a'))!.c).toBe('60');
    expect(await db.prepare('SELECT is_planned, note FROM transactions WHERE id = ?').bind(id).first()).toEqual({
      is_planned: 0,
      note: null,
    });
    // Planned stays planned, and a real row may be sent `isPlanned: false`.
    const planned = await buy('a', '10', day('2026-01-11'), { isPlanned: true });
    await updateTransaction(db, { userId: USER, id: planned, isPlanned: true, amount: '12', refAmount: '12' });
    await updateTransaction(db, { userId: USER, id, isPlanned: false, amount: '41', refAmount: '41' });
    expect((await account('a'))!.c).toBe('59');
  });

  it('only rewrites the row while it is planned or trashed, and applies it when it becomes real', async () => {
    await seedAccount('a');
    const planned = await buy('a', '40', day('2026-01-10'), { isPlanned: true });
    await updateTransaction(db, { userId: USER, id: planned, amount: '10', refAmount: '10' });
    expect((await account('a'))!.c).toBe('100');
    await updateTransaction(db, { userId: USER, id: planned, isPlanned: false });
    expect((await account('a'))!.c).toBe('90');

    await trashTransaction(db, { userId: USER, id: planned });
    await updateTransaction(db, { userId: USER, id: planned, amount: '30', refAmount: '30' });
    expect((await account('a'))!.c).toBe('100');
    await restoreTransaction(db, { userId: USER, id: planned });
    expect((await account('a'))!.c).toBe('70');
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
  });

  it('keeps unspecified fields, clears nullable ones, and validates', async () => {
    await seedAccount('a');
    const id = await buy('a', '40', day('2026-01-10'), { note: 'coffee' });
    await updateTransaction(db, { userId: USER, id, note: null });
    const row = await db.prepare('SELECT note, amount, time FROM transactions WHERE id = ?').bind(id).first();
    expect(row).toMatchObject({ note: null, amount: '40', time: day('2026-01-10').getTime() });
    await expect(updateTransaction(db, { userId: USER, id, amount: '0' })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateTransaction(db, { userId: 'other', id, note: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    expect((await account('a'))!.c).toBe('60');
  });
});

describe('moving a transaction to another account', () => {
  const txRow = (id: string) =>
    db
      .prepare('SELECT account_id a, currency_code c, amount, ref_amount r FROM transactions WHERE id = ?')
      .bind(id)
      .first<{ a: string; c: string; amount: string; r: string }>();

  it('takes the contribution off one account and puts it on the other, history included', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '200' });
    const id = await buy('a', '40', day('2026-01-10'));
    await updateTransaction(db, { userId: USER, id, accountId: 'b' });
    expect(await account('a')).toMatchObject({ c: '100', r: '100' });
    expect(await account('b')).toMatchObject({ c: '160', r: '160' });
    expect(await history('a')).toEqual([]);
    expect(await history('b')).toEqual([{ date: '2026-01-10', amount: '160' }]);
    expect(await txRow(id)).toMatchObject({ a: 'b', c: 'USD', amount: '40' });
    for (const accountId of ['a', 'b']) expect((await checkInvariant(db, { accountId })).ok).toBe(true);
  });

  it('can change amount and type in the same step, and needs a new amount for another currency', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('p', { currency: 'PLN', initial: '1000', refInitial: '250' });
    const id = await buy('a', '40');
    await expect(updateTransaction(db, { userId: USER, id, accountId: 'p' })).rejects.toBeInstanceOf(ValidationError);
    expect(await account('a')).toMatchObject({ c: '60' });

    await updateTransaction(db, { userId: USER, id, accountId: 'p', amount: '160', type: 'income' });
    expect(await account('a')).toMatchObject({ c: '100', r: '100' });
    expect(await account('p')).toMatchObject({ c: '1160', r: '290' }); // 160 PLN in, base value 40 kept
    expect(await txRow(id)).toMatchObject({ a: 'p', c: 'PLN', amount: '160', r: '40' });
    for (const accountId of ['a', 'p']) expect((await checkInvariant(db, { accountId })).ok).toBe(true);
  });

  it('moves a planned or trashed row without touching either balance', async () => {
    await seedAccount('a');
    await seedAccount('b');
    const planned = await buy('a', '10', day('2026-01-10'), { isPlanned: true });
    const trashed = await buy('a', '20');
    await trashTransaction(db, { userId: USER, id: trashed });
    await updateTransaction(db, { userId: USER, id: planned, accountId: 'b' });
    await updateTransaction(db, { userId: USER, id: trashed, accountId: 'b' });
    expect(await account('a')).toMatchObject({ c: '100' });
    expect(await account('b')).toMatchObject({ c: '100' });
    await restoreTransaction(db, { userId: USER, id: trashed });
    expect(await account('b')).toMatchObject({ c: '80' }); // restored where it now lives
    expect((await checkInvariant(db, { accountId: 'b' })).ok).toBe(true);
  });

  it("refuses another user's account and an unknown one, and changes nothing", async () => {
    await seedAccount('a');
    await seedAccount('theirs', { user: 'u2' });
    const id = await buy('a', '30');
    await expect(updateTransaction(db, { userId: USER, id, accountId: 'theirs' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(updateTransaction(db, { userId: USER, id, accountId: 'nope' })).rejects.toBeInstanceOf(NotFoundError);
    expect(await account('a')).toMatchObject({ c: '70' });
    expect((await txRow(id))!.a).toBe('a');
  });
});

describe('createTransfer', () => {
  it('moves money between currencies atomically with linked legs', async () => {
    await seedAccount('usd', { initial: '1000' });
    await seedAccount('pln', { currency: 'PLN', initial: '0', refInitial: '0' });
    const ids = await createTransfer(db, {
      userId: USER,
      fromAccountId: 'usd',
      toAccountId: 'pln',
      fromAmount: '100',
      toAmount: '400',
      refAmount: '100',
      time: day('2026-01-10'),
    });
    expect(await account('usd')).toMatchObject({ c: '900', r: '900' });
    expect(await account('pln')).toMatchObject({ c: '400', r: '100' });
    const legs = await db
      .prepare('SELECT type, transfer_id t, transfer_nature n FROM transactions ORDER BY type')
      .all<{ type: string; t: string; n: string }>();
    expect(legs.results.map((l) => l.type)).toEqual(['expense', 'income']);
    expect(legs.results.every((l) => l.t === ids.transferId && l.n === 'transfer_between_user_accounts')).toBe(true);
    expect((await checkInvariant(db, { accountId: 'usd' })).ok).toBe(true);
    expect((await checkInvariant(db, { accountId: 'pln' })).ok).toBe(true);
  });

  it('refuses a transfer to the same account, and trashing a single leg', async () => {
    await seedAccount('a');
    await seedAccount('b');
    await expect(
      createTransfer(db, {
        userId: USER,
        fromAccountId: 'a',
        toAccountId: 'a',
        fromAmount: '1',
        toAmount: '1',
        refAmount: '1',
        time: day('2026-01-10'),
      }),
    ).rejects.toThrow(ValidationError);
    await createTransfer(db, {
      userId: USER,
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '1',
      toAmount: '1',
      refAmount: '1',
      time: day('2026-01-10'),
    });
    const leg = await db.prepare('SELECT id FROM transactions LIMIT 1').first<{ id: string }>();
    await expect(trashTransaction(db, { userId: USER, id: leg!.id })).rejects.toThrow(ValidationError);
  });
});

describe('withCasSet', () => {
  const move = (delta: string) => ({ delta: new Big(delta), refDelta: new Big(delta) });

  it('moves several accounts in one atomic batch', async () => {
    for (const id of ['a', 'b', 'c']) await seedAccount(id);
    const wrote = await withCasSet(db, {
      userId: USER,
      accountIds: ['a', 'b', 'c', 'a'],
      plan: async () => ({
        deltas: new Map([
          ['a', move('-10')],
          ['b', move('4')],
          ['c', move('6')],
        ]),
        followUps: [],
      }),
    });
    expect(wrote).toBe(true);
    expect(await account('a')).toMatchObject({ c: '90', r: '90', v: 1 });
    expect(await account('b')).toMatchObject({ c: '104', r: '104', v: 1 });
    expect(await account('c')).toMatchObject({ c: '106', r: '106', v: 1 });
    expect(ledgerStats).toEqual({ attempts: 1, writes: 1 });
  });

  it('locks an account without a delta and retries when another writer moved one of them', async () => {
    for (const id of ['a', 'b', 'c']) await seedAccount(id);
    let calls = 0;
    const wrote = await withCasSet(db, {
      userId: USER,
      accountIds: ['a', 'b', 'c'],
      plan: async () => {
        calls++;
        if (calls === 1) await db.prepare("UPDATE accounts SET version = version + 1 WHERE id = 'c'").run();
        return {
          deltas: new Map([
            ['a', move('-5')],
            ['b', move('5')],
          ]),
          followUps: [],
        };
      },
    });
    expect(wrote).toBe(true);
    expect(ledgerStats).toEqual({ attempts: 2, writes: 1 });
    expect(await account('a')).toMatchObject({ c: '95', v: 1 });
    expect(await account('b')).toMatchObject({ c: '105', v: 1 });
    expect(await account('c')).toMatchObject({ c: '100', v: 2 });
  });

  it('writes nothing when the plan is empty', async () => {
    await seedAccount('a');
    await seedAccount('b');
    const wrote = await withCasSet(db, { userId: USER, accountIds: ['a', 'b'], plan: async () => null });
    expect(wrote).toBe(false);
    expect(await account('a')).toMatchObject({ c: '100', v: 0 });
    expect(ledgerStats.writes).toBe(0);
  });

  it('commits nothing while the guard is false', async () => {
    await seedAccount('a');
    await seedAccount('b');
    await expect(
      withCasSet(db, {
        userId: USER,
        accountIds: ['a', 'b'],
        plan: async () => ({
          deltas: new Map([['a', move('1')]]),
          guard: { sql: '0 = ?', params: [1] },
          followUps: [],
        }),
      }),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect(await account('a')).toMatchObject({ c: '100', v: 0 });
    expect(await account('b')).toMatchObject({ c: '100', v: 0 });
  });
});

describe('without a Durable Object in front', () => {
  it('stays correct under concurrency but pays for it in CAS retries', async () => {
    await seedAccount('a', { initial: '0' });
    await Promise.all(
      Array.from({ length: 20 }, () =>
        createTransaction(db, {
          userId: USER,
          accountId: 'a',
          type: 'income',
          amount: '1.1',
          refAmount: '1.1',
          time: day('2026-01-10'),
        }),
      ),
    );
    expect((await account('a'))!.c).toBe('22');
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
    expect(ledgerStats.writes).toBe(20);
    expect(ledgerStats.attempts).toBeGreaterThan(ledgerStats.writes);
  });
});

describe('bulk and trash operations', () => {
  it('trashes and restores many rows, skipping unknown ids and other users', async () => {
    await seedAccount('a');
    await seedAccount('theirs', { user: 'u2' });
    const one = await buy('a', '10');
    const two = await buy('a', '20');
    const theirs = await createTransaction(db, {
      userId: 'u2',
      accountId: 'theirs',
      type: 'expense',
      amount: '5',
      refAmount: '5',
      time: day('2026-01-10'),
    });

    const trashed = await trashTransactions(db, { userId: USER, ids: [one, two, theirs, 'missing'] });
    expect(trashed).toEqual({ processed: 2, skipped: [theirs, 'missing'] });
    expect((await account('a'))!.c).toBe('100');
    expect((await account('theirs'))!.c).toBe('95');

    const restored = await restoreTransactions(db, { userId: USER, ids: [one] });
    expect(restored).toEqual({ processed: 1, skipped: [] });
    expect((await account('a'))!.c).toBe('90');
    expect((await checkInvariant(db, { accountId: 'a' })).ok).toBe(true);
  });

  it('deletes only trashed rows for good, without moving a balance', async () => {
    await seedAccount('a');
    const live = await buy('a', '10');
    const gone = await buy('a', '20');
    await trashTransaction(db, { userId: USER, id: gone });

    const result = await deleteTrashedTransactions(db, { userId: USER, ids: [live, gone] });
    expect(result).toEqual({ processed: 1, skipped: [live] });
    expect((await account('a'))!.c).toBe('90');
    const left = await db.prepare('SELECT id FROM transactions').all<{ id: string }>();
    expect(left.results.map((r) => r.id)).toEqual([live]);
    expect(await deleteTrashedTransactions(db, { userId: USER, ids: [] })).toEqual({ processed: 0, skipped: [] });
  });

  it('purges only what has been in the trash longer than the cutoff', async () => {
    await seedAccount('a');
    const old = await buy('a', '10');
    const recent = await buy('a', '20');
    await trashTransaction(db, { userId: USER, id: old });
    await trashTransaction(db, { userId: USER, id: recent });
    await db
      .prepare('UPDATE transactions SET deleted_at = ? WHERE id = ?')
      .bind(day('2026-01-01').getTime(), old)
      .run();

    const cutoff = day('2026-02-01');
    expect(await usersWithExpiredTrash(db, cutoff)).toEqual([USER]);
    expect(await purgeTrash(db, { userId: USER, olderThan: cutoff })).toBe(1);
    expect(await usersWithExpiredTrash(db, cutoff)).toEqual([]);
    const left = await db.prepare('SELECT id FROM transactions').all<{ id: string }>();
    expect(left.results.map((r) => r.id)).toEqual([recent]);
  });

  it('records a balance adjustment as a transaction and refuses a stale one', async () => {
    await seedAccount('adj', { initial: '100' });
    const base = { userId: USER, accountId: 'adj', time: day('2026-01-01'), note: 'Balance adjustment' };
    await adjustBalance(db, { ...base, expectedBalance: '100', type: 'income', amount: '25.5', refAmount: '25.5' });
    expect((await account('adj'))?.c).toBe('125.5');

    await expect(
      adjustBalance(db, { ...base, expectedBalance: '100', type: 'expense', amount: '10', refAmount: '10' }),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect((await account('adj'))?.c).toBe('125.5');
    expect((await checkInvariant(db, { accountId: 'adj' })).ok).toBe(true);
  });

  it('trashes and restores both legs of a transfer together, across currencies', async () => {
    await seedAccount('usd', { initial: '1000' });
    await seedAccount('pln', { currency: 'PLN', initial: '0', refInitial: '0' });
    const { transferId } = await createTransfer(db, {
      userId: USER,
      fromAccountId: 'usd',
      toAccountId: 'pln',
      fromAmount: '100',
      toAmount: '400',
      refAmount: '100',
      time: day('2026-01-10'),
    });

    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    expect([(await account('usd'))?.c, (await account('pln'))?.c]).toEqual(['1000', '0']);
    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    expect((await account('usd'))?.c).toBe('1000');

    await setTransferTrashed(db, { userId: USER, transferId, trashed: false });
    expect([(await account('usd'))?.c, (await account('pln'))?.c]).toEqual(['900', '400']);
    expect((await checkInvariant(db, { accountId: 'usd' })).ok).toBe(true);
    expect((await checkInvariant(db, { accountId: 'pln' })).ok).toBe(true);

    await expect(setTransferTrashed(db, { userId: 'other', transferId, trashed: true })).rejects.toThrow(NotFoundError);
  });

  it('purges a trashed transfer with both of its legs', async () => {
    await seedAccount('a');
    await seedAccount('b');
    const { transferId } = await createTransfer(db, {
      userId: USER,
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '10',
      toAmount: '10',
      refAmount: '10',
      time: day('2026-01-10'),
    });
    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    await db.prepare('UPDATE transactions SET deleted_at = ?').bind(day('2026-01-01').getTime()).run();
    expect(await purgeTrash(db, { userId: USER, olderThan: day('2026-02-01') })).toBe(2);
  });

  it('rewrites the base-currency mirror of an account without touching its own amounts', async () => {
    await seedAccount('eur', { currency: 'PLN', initial: '100', refInitial: '100' });
    const spend = await buy('eur', '10');
    const earn = await createTransaction(db, {
      userId: USER,
      accountId: 'eur',
      type: 'income',
      amount: '40',
      refAmount: '40',
      time: day('2026-01-12'),
    });
    const planned = await createTransaction(db, {
      userId: USER,
      accountId: 'eur',
      type: 'expense',
      amount: '5',
      refAmount: '5',
      time: day('2026-01-13'),
      isPlanned: true,
    });

    // The base currency changed to PLN at 4 PLN per EUR.
    await applyRevalue(db, {
      userId: USER,
      accountId: 'eur',
      refInitialBalance: '400',
      refCreditLimit: '2000',
      refAmounts: { [spend]: '40', [earn]: '160', [planned]: '20' },
    });

    const row = await db
      .prepare(
        `SELECT current_balance c, ref_current_balance r, ref_initial_balance i, credit_limit l, ref_credit_limit rl
         FROM accounts WHERE id = ?`,
      )
      .bind('eur')
      .first<{ c: string; r: string; i: string; l: string; rl: string }>();
    // 400 - 40 + 160; the planned row does not count and the account's own balance and limit are unchanged.
    expect(row).toEqual({ c: '130', r: '520', i: '400', l: '0', rl: '2000' });
    const refs = await db
      .prepare('SELECT amount, ref_amount FROM transactions WHERE account_id = ? ORDER BY time')
      .bind('eur')
      .all<{ amount: string; ref_amount: string }>();
    expect(refs.results.map((r) => [r.amount, r.ref_amount])).toEqual([
      ['10', '40'],
      ['40', '160'],
      ['5', '20'],
    ]);
    expect((await history('eur')).at(-1)?.amount).toBe('520');
    expect((await checkInvariant(db, { accountId: 'eur' })).ok).toBe(true);
  });

  it('updates every listed row when the values span several chunks', async () => {
    await seedAccount('eur', { currency: 'PLN', initial: '100', refInitial: '100' });
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await buy('eur', '10', day(`2026-01-${10 + i}`)));
    const refAmounts = Object.fromEntries(ids.map((id, i) => [id, String(40 + i)]));

    // Records the JSON payload of every bound statement so the chunk sizes can be checked.
    const payloadKeys: number[] = [];
    const spy = new Proxy(db, {
      get(target, prop) {
        const value = (target as any)[prop];
        if (prop !== 'prepare') return typeof value === 'function' ? value.bind(target) : value;
        return (sql: string) => {
          const statement = target.prepare(sql);
          return new Proxy(statement, {
            get(st, p2) {
              if (p2 !== 'bind')
                return typeof (st as any)[p2] === 'function' ? (st as any)[p2].bind(st) : (st as any)[p2];
              return (...args: unknown[]) => {
                const json = args.find((a) => typeof a === 'string' && a.startsWith('{"'));
                if (typeof json === 'string') payloadKeys.push(Object.keys(JSON.parse(json)).length);
                return st.bind(...args);
              };
            },
          });
        };
      },
    });

    await applyRevalue(spy, {
      userId: USER,
      accountId: 'eur',
      refInitialBalance: '400',
      refCreditLimit: '0',
      refAmounts,
      chunkSize: 3,
    });
    expect(payloadKeys).toEqual([3, 3, 1]);

    const refs = await db
      .prepare('SELECT ref_amount FROM transactions WHERE account_id = ? ORDER BY time')
      .bind('eur')
      .all<{ ref_amount: string }>();
    expect(refs.results.map((r) => r.ref_amount)).toEqual(['40', '41', '42', '43', '44', '45', '46']);
    expect((await account('eur'))?.r).toBe('99'); // 400 - (40 + ... + 46)
  });
});

describe('resolveTransferAmounts', () => {
  /** A leg that ends in `currencyCode`; `storedCurrencyCode` is where it was before the edit. */
  const leg = (currencyCode: string, storedAmount: string, sentAmount?: string, storedCurrencyCode = currencyCode) => ({
    currencyCode,
    decimals: currencyCode === 'JPY' ? 0 : 2,
    storedAmount,
    storedCurrencyCode,
    sentAmount,
  });

  it('mirrors one sent amount onto both legs in one currency', () => {
    expect(resolveTransferAmounts(leg('USD', '30', '40'), leg('USD', '30'))).toEqual({
      fromAmount: '40',
      toAmount: '40',
    });
    expect(resolveTransferAmounts(leg('USD', '30'), leg('USD', '30', '40'))).toEqual({
      fromAmount: '40',
      toAmount: '40',
    });
  });

  it('accepts two equal amounts in one currency and refuses two different ones', () => {
    expect(resolveTransferAmounts(leg('USD', '30', '40'), leg('USD', '30', '40.00'))).toEqual({
      fromAmount: '40',
      toAmount: '40',
    });
    expect(() => resolveTransferAmounts(leg('USD', '30', '40'), leg('USD', '30', '41'))).toThrow(
      'in one currency both legs carry the same amount',
    );
  });

  it('needs both amounts to change a pair in two currencies', () => {
    expect(() => resolveTransferAmounts(leg('USD', '100', '110'), leg('PLN', '400'))).toThrow(
      'fromAmount and toAmount are both needed',
    );
    expect(() => resolveTransferAmounts(leg('USD', '100'), leg('PLN', '400', '440'))).toThrow(ValidationError);
    expect(resolveTransferAmounts(leg('USD', '100', '110'), leg('PLN', '400', '440'))).toEqual({
      fromAmount: '110',
      toAmount: '440',
    });
  });

  it('keeps each amount and rounds it half-up when its leg moves to another currency', () => {
    expect(resolveTransferAmounts(leg('USD', '10.5'), leg('JPY', '10.5', undefined, 'USD'))).toEqual({
      fromAmount: '10.5',
      toAmount: '11',
    });
    expect(resolveTransferAmounts(leg('USD', '100'), leg('PLN', '400'))).toEqual({
      fromAmount: '100',
      toAmount: '400',
    });
  });

  it('lets the source amount win when a pair in two currencies ends up in one', () => {
    expect(resolveTransferAmounts(leg('USD', '10'), leg('USD', '40', undefined, 'PLN'))).toEqual({
      fromAmount: '10',
      toAmount: '10',
    });
  });

  it('refuses a kept amount that rounds to zero and asks for the amount', () => {
    expect(() => resolveTransferAmounts(leg('USD', '5'), leg('JPY', '0.4', undefined, 'USD'))).toThrow(
      'toAmount rounds to zero in JPY; send toAmount',
    );
  });
});

type Price = (p: { currencyCode: string; amount: string; time: Date }) => Promise<string>;

describe('updateTransfer', () => {
  const legs = async (transferId: string) => {
    const { results } = await db
      .prepare(
        `SELECT id, account_id a, currency_code c, type, amount, ref_amount r, time, note FROM transactions
         WHERE transfer_id = ? ORDER BY type`,
      )
      .bind(transferId)
      .all<{ id: string; a: string; c: string; type: string; amount: string; r: string; time: number; note: string }>();
    const [expense, income] = results;
    // The expense leg is always the source and the income leg the target: an edit never swaps the roles.
    expect([expense?.type, income?.type]).toEqual(['expense', 'income']);
    return { expense: expense!, income: income! };
  };
  const invariantsOk = async (...ids: string[]) => {
    for (const accountId of ids) expect((await checkInvariant(db, { accountId })).ok, accountId).toBe(true);
  };
  /** Fake pricing: 4 base units per unit of any currency. Records its calls. */
  const pricing = () => {
    const calls: Parameters<Price>[0][] = [];
    const price: Price = async (p) => {
      calls.push(p);
      return new Big(p.amount).times(4).toFixed();
    };
    return { calls, price };
  };
  const transfer = async (
    fromAccountId: string,
    toAccountId: string,
    p: { fromAmount?: string; toAmount?: string; refAmount?: string; note?: string } = {},
  ) =>
    (
      await createTransfer(db, {
        userId: USER,
        fromAccountId,
        toAccountId,
        fromAmount: p.fromAmount ?? '30',
        toAmount: p.toAmount ?? p.fromAmount ?? '30',
        refAmount: p.refAmount ?? '120',
        time: day('2026-01-10'),
        note: p.note,
      })
    ).transferId;

  it('mirrors a new amount onto both legs, prices it once and rebuilds the history', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b');
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, fromAmount: '40', price });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ currencyCode: 'USD', amount: '40' });
    const { expense, income } = await legs(transferId);
    expect([expense.amount, income.amount, expense.r, income.r]).toEqual(['40', '40', '160', '160']);
    expect(await account('a')).toMatchObject({ c: '60', r: '-60' });
    expect(await account('b')).toMatchObject({ c: '40', r: '160' });
    expect(await history('a')).toEqual([{ date: '2026-01-10', amount: '-60' }]);
    expect(await history('b')).toEqual([{ date: '2026-01-10', amount: '160' }]);
    await invariantsOk('a', 'b');
  });

  it('needs both amounts across currencies and changes nothing without them', async () => {
    await seedAccount('usd', { initial: '1000' });
    await seedAccount('pln', { currency: 'PLN', initial: '0', refInitial: '0' });
    const transferId = await transfer('usd', 'pln', { fromAmount: '100', toAmount: '400', refAmount: '100' });
    const before = [await account('usd'), await account('pln'), await legs(transferId)];
    const { calls, price } = pricing();

    await expect(updateTransfer(db, { userId: USER, transferId, fromAmount: '110', price })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect([await account('usd'), await account('pln'), await legs(transferId)]).toEqual(before);

    await updateTransfer(db, { userId: USER, transferId, fromAmount: '110', toAmount: '440', price });
    expect(calls).toHaveLength(1);
    expect(await account('usd')).toMatchObject({ c: '890', r: '560' });
    expect(await account('pln')).toMatchObject({ c: '440', r: '440' });
    await invariantsOk('usd', 'pln');
  });

  it('moves both legs to two other accounts in one step', async () => {
    for (const id of ['a', 'b', 'c', 'd']) await seedAccount(id);
    const transferId = await transfer('a', 'b');
    const { price } = pricing();

    await updateTransfer(db, {
      userId: USER,
      transferId,
      fromAccountId: 'c',
      toAccountId: 'd',
      fromAmount: '20',
      price,
    });
    expect(await account('a')).toMatchObject({ c: '100', r: '100' });
    expect(await account('b')).toMatchObject({ c: '100', r: '100' });
    expect(await account('c')).toMatchObject({ c: '80', r: '20' });
    expect(await account('d')).toMatchObject({ c: '120', r: '180' });
    const { expense, income } = await legs(transferId);
    expect([expense.a, expense.c, income.a, income.c]).toEqual(['c', 'USD', 'd', 'USD']);
    expect(await history('a')).toEqual([]);
    expect(await history('b')).toEqual([]);
    expect(await history('c')).toEqual([{ date: '2026-01-10', amount: '20' }]);
    expect(await history('d')).toEqual([{ date: '2026-01-10', amount: '180' }]);
    await invariantsOk('a', 'b', 'c', 'd');
  });

  it('swaps source and target, keeping the expense leg on the source', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, fromAccountId: 'b', toAccountId: 'a', price });
    expect(calls).toHaveLength(0);
    expect(await account('a')).toMatchObject({ c: '130', r: '130' });
    expect(await account('b')).toMatchObject({ c: '-30', r: '-30' });
    const { expense, income } = await legs(transferId);
    expect([expense.a, income.a]).toEqual(['b', 'a']);
    await invariantsOk('a', 'b');
  });

  it('moves the target into another currency and keeps the ref while the source is unchanged', async () => {
    await seedAccount('usd', { initial: '1000' });
    await seedAccount('usd2', { initial: '0' });
    await seedAccount('pln', { currency: 'PLN', initial: '0', refInitial: '0' });
    const transferId = await transfer('usd', 'usd2', { fromAmount: '100', refAmount: '100' });
    const { calls, price } = pricing();

    await updateTransfer(db, {
      userId: USER,
      transferId,
      toAccountId: 'pln',
      fromAmount: '100',
      toAmount: '400',
      price,
    });
    expect(calls).toHaveLength(0);
    const { income } = await legs(transferId);
    expect(income).toMatchObject({ a: 'pln', c: 'PLN', amount: '400', r: '100' });
    expect(await account('usd2')).toMatchObject({ c: '0', r: '0' });
    expect(await account('pln')).toMatchObject({ c: '400', r: '100' });
    await invariantsOk('usd', 'usd2', 'pln');
  });

  it('keeps the amount, rounded, when the target moves to a currency with fewer decimals', async () => {
    await db.prepare("INSERT INTO currencies (code, name, decimals) VALUES ('JPY', 'Yen', 0)").run();
    await seedAccount('usd', { initial: '100' });
    await seedAccount('usd2', { initial: '0' });
    await seedAccount('jpy', { currency: 'JPY', initial: '0', refInitial: '0' });
    const transferId = await transfer('usd', 'usd2', { fromAmount: '10.5', refAmount: '10.5' });
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, toAccountId: 'jpy', price });
    expect(calls).toHaveLength(0);
    const { expense, income } = await legs(transferId);
    expect([expense.amount, income.amount, income.c]).toEqual(['10.5', '11', 'JPY']);
    await invariantsOk('usd', 'usd2', 'jpy');
  });

  it('moves the history to the new day and prices the new day', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, time: day('2026-02-10'), price });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.time).toEqual(day('2026-02-10'));
    expect(await account('a')).toMatchObject({ c: '70', r: '-20' });
    expect(await account('b')).toMatchObject({ c: '30', r: '120' });
    expect(await history('a')).toEqual([{ date: '2026-02-10', amount: '-20' }]);
    expect(await history('b')).toEqual([{ date: '2026-02-10', amount: '120' }]);
    const { expense, income } = await legs(transferId);
    expect([expense.time, income.time]).toEqual([day('2026-02-10').getTime(), day('2026-02-10').getTime()]);
    await invariantsOk('a', 'b');
  });

  it('changes the note on both legs without pricing or moving a balance', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30', note: 'rent' });
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, note: 'savings', price });
    expect(calls).toHaveLength(0);
    const { expense, income } = await legs(transferId);
    expect([expense.note, income.note]).toEqual(['savings', 'savings']);
    expect(await account('a')).toMatchObject({ c: '70', r: '70' });
    expect(await account('b')).toMatchObject({ c: '30', r: '30' });

    await updateTransfer(db, { userId: USER, transferId, note: null, price });
    expect((await legs(transferId)).income.note).toBeNull();
    await invariantsOk('a', 'b');
  });

  it('writes nothing when every sent value is already stored', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { note: 'rent' });
    const before = [await account('a'), await account('b'), ledgerStats.writes];
    const { calls, price } = pricing();

    await updateTransfer(db, {
      userId: USER,
      transferId,
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '30.00',
      toAmount: '30',
      time: day('2026-01-10'),
      note: 'rent',
      price,
    });
    expect([await account('a'), await account('b'), ledgerStats.writes]).toEqual(before);
    expect(calls).toHaveLength(0);
  });

  it('uses a sent refAmount as it is', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b');
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, fromAmount: '50', refAmount: '7.5', price });
    expect(calls).toHaveLength(0);
    const { expense, income } = await legs(transferId);
    expect([expense.r, income.r]).toEqual(['7.5', '7.5']);
    await invariantsOk('a', 'b');
  });

  it('refuses a trashed, unknown, foreign or one-legged transfer, and the same account twice', async () => {
    await seedAccount('a');
    await seedAccount('b');
    await seedAccount('theirs', { user: 'u2' });
    const transferId = await transfer('a', 'b');
    const { price } = pricing();
    const edit = (p: { fromAccountId?: string; toAccountId?: string; note?: string }) =>
      updateTransfer(db, { userId: USER, transferId, price, ...p });

    await expect(edit({ toAccountId: 'a' })).rejects.toThrow('a transfer needs two different accounts');
    await expect(edit({ fromAccountId: 'b' })).rejects.toBeInstanceOf(ValidationError);
    await expect(edit({ toAccountId: 'theirs' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateTransfer(db, { userId: 'u2', transferId, note: 'x', price })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(updateTransfer(db, { userId: USER, transferId: 'missing', note: 'x', price })).rejects.toBeInstanceOf(
      NotFoundError,
    );

    const trashed = await transfer('a', 'b');
    await setTransferTrashed(db, { userId: USER, transferId: trashed, trashed: true });
    await expect(updateTransfer(db, { userId: USER, transferId: trashed, note: 'x', price })).rejects.toThrow(
      'restore it first',
    );

    const { income } = await legs(transferId);
    await db.prepare('DELETE FROM transactions WHERE id = ?').bind(income.id).run();
    await expect(edit({ note: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('retries when another writer moved one of the accounts during the edit', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    ledgerStats.attempts = 0;
    ledgerStats.writes = 0;
    let calls = 0;
    const price: Price = async (p) => {
      calls++;
      if (calls === 1) {
        await createTransaction(db, {
          userId: USER,
          accountId: 'b',
          type: 'income',
          amount: '5',
          refAmount: '5',
          time: day('2026-01-11'),
        });
      }
      return p.amount;
    };

    await updateTransfer(db, { userId: USER, transferId, fromAmount: '40', price });
    // Two attempts for the edit (the first one loses), one for the transaction recorded in between.
    expect(ledgerStats).toEqual({ attempts: 3, writes: 2 });
    expect(await account('a')).toMatchObject({ c: '60', r: '60' });
    expect(await account('b')).toMatchObject({ c: '45', r: '45' });
    await invariantsOk('a', 'b');
  });

  it('does not commit when a leg changed behind the version, and retries with the new leg', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    const { expense } = await legs(transferId);
    ledgerStats.attempts = 0;
    ledgerStats.writes = 0;
    let calls = 0;
    const price: Price = async (p) => {
      calls++;
      // A writer outside the ledger changes the expense leg and its balance without bumping the version.
      if (calls === 1) {
        await db.batch([
          db.prepare("UPDATE transactions SET amount = '35' WHERE id = ?").bind(expense.id),
          db.prepare("UPDATE accounts SET current_balance = '65' WHERE id = 'a'"),
        ]);
      }
      return p.amount;
    };

    await updateTransfer(db, { userId: USER, transferId, fromAmount: '40', price });
    expect(ledgerStats).toEqual({ attempts: 2, writes: 1 });
    expect(await account('a')).toMatchObject({ c: '60', r: '60' });
    expect(await account('b')).toMatchObject({ c: '40', r: '40' });
    await invariantsOk('a', 'b');
  });

  it('stays correct when two edits of one transfer race without a Durable Object', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    ledgerStats.attempts = 0;
    ledgerStats.writes = 0;
    // Both edits need a new ref, so both call `price`. The first two calls wait for each other, so both edits have
    // read the same account versions before either commits: one batch must lose and retry.
    let arrived = 0;
    let release!: () => void;
    const bothRead = new Promise<void>((resolve) => (release = resolve));
    const price: Price = async (p) => {
      if (++arrived === 2) release();
      await bothRead;
      return p.amount;
    };

    await Promise.all([
      updateTransfer(db, { userId: USER, transferId, fromAmount: '40', price }),
      updateTransfer(db, { userId: USER, transferId, time: day('2026-02-10'), note: 'raced', price }),
    ]);
    // Two first attempts, one of which loses, plus the loser's retry.
    expect(ledgerStats).toEqual({ attempts: 3, writes: 2 });
    expect(arrived).toBe(3);
    const { expense, income } = await legs(transferId);
    expect([expense.amount, income.amount, expense.r, income.r]).toEqual(['40', '40', '40', '40']);
    expect([expense.time, income.time]).toEqual([day('2026-02-10').getTime(), day('2026-02-10').getTime()]);
    expect([expense.note, income.note]).toEqual(['raced', 'raced']);
    expect(await account('a')).toMatchObject({ c: '60', r: '60' });
    expect(await account('b')).toMatchObject({ c: '40', r: '40' });
    await invariantsOk('a', 'b');
  });

  it('rounds a kept amount half-up to 3 decimals, and refuses one that rounds to zero', async () => {
    await db.prepare("INSERT INTO currencies (code, name, decimals) VALUES ('KWD', 'Dinar', 3)").run();
    await seedAccount('usd', { initial: '100' });
    await seedAccount('usd2', { initial: '0' });
    await seedAccount('kwd', { currency: 'KWD', initial: '0', refInitial: '0' });
    const transferId = await transfer('usd', 'usd2', { fromAmount: '10.1235', refAmount: '10.1235' });
    const tiny = await transfer('usd', 'usd2', { fromAmount: '0.0004', refAmount: '0.0004' });
    const { calls, price } = pricing();

    await updateTransfer(db, { userId: USER, transferId, toAccountId: 'kwd', price });
    const { expense, income } = await legs(transferId);
    expect([expense.amount, income.amount, income.c, income.r]).toEqual(['10.1235', '10.124', 'KWD', '10.1235']);
    expect(await account('kwd')).toMatchObject({ c: '10.124', r: '10.1235' });

    const before = [await account('usd2'), await account('kwd'), await legs(tiny)];
    await expect(updateTransfer(db, { userId: USER, transferId: tiny, toAccountId: 'kwd', price })).rejects.toThrow(
      'toAmount rounds to zero in KWD; send toAmount',
    );
    expect([await account('usd2'), await account('kwd'), await legs(tiny)]).toEqual(before);
    expect(calls).toHaveLength(0);
    await invariantsOk('usd', 'usd2', 'kwd');
  });

  it('moves the history across months between the other rows of both accounts', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    await buy('a', '10', day('2026-01-05'));
    await buy('b', '5', day('2026-02-20'));
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    expect(await history('a')).toEqual([
      { date: '2026-01-05', amount: '90' },
      { date: '2026-01-10', amount: '60' },
    ]);
    expect(await history('b')).toEqual([
      { date: '2026-01-10', amount: '30' },
      { date: '2026-02-20', amount: '25' },
    ]);
    const price: Price = async (p) => p.amount;

    await updateTransfer(db, { userId: USER, transferId, time: day('2026-02-10'), price });
    expect(await history('a')).toEqual([
      { date: '2026-01-05', amount: '90' },
      { date: '2026-02-10', amount: '60' },
    ]);
    expect(await history('b')).toEqual([
      { date: '2026-02-10', amount: '30' },
      { date: '2026-02-20', amount: '25' },
    ]);

    // Back into the previous year: the transfer now comes before every other row.
    await updateTransfer(db, { userId: USER, transferId, time: day('2025-12-15'), price });
    expect(await history('a')).toEqual([
      { date: '2025-12-15', amount: '70' },
      { date: '2026-01-05', amount: '60' },
    ]);
    expect(await history('b')).toEqual([
      { date: '2025-12-15', amount: '30' },
      { date: '2026-02-20', amount: '25' },
    ]);
    expect(await account('a')).toMatchObject({ c: '60', r: '60' });
    expect(await account('b')).toMatchObject({ c: '25', r: '25' });
    await invariantsOk('a', 'b');
  });

  it('writes nothing when pricing the new amount fails or prices it at zero', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    const snapshot = async () => [
      await account('a'),
      await account('b'),
      await legs(transferId),
      await history('a'),
      await history('b'),
    ];
    const before = await snapshot();
    const writes = ledgerStats.writes;
    const noRate: Price = async () => {
      throw new ValidationError('no exchange rate from XYZ on 2026-01-10; send refAmount');
    };

    await expect(updateTransfer(db, { userId: USER, transferId, fromAmount: '40', price: noRate })).rejects.toThrow(
      'send refAmount',
    );
    await expect(
      updateTransfer(db, { userId: USER, transferId, fromAmount: '40', price: async () => '0' }),
    ).rejects.toThrow('refAmount must be greater than zero');
    expect(await snapshot()).toEqual(before);
    expect(ledgerStats.writes).toBe(writes);
  });

  it('refuses zero, negative and malformed amounts and changes nothing', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    await seedAccount('pln', { currency: 'PLN', initial: '0', refInitial: '0' });
    const same = await transfer('a', 'b', { refAmount: '30' });
    const cross = await transfer('a', 'pln', { fromAmount: '10', toAmount: '40', refAmount: '10' });
    const before = [await account('a'), await account('b'), await account('pln'), await legs(same), await legs(cross)];
    const { calls, price } = pricing();

    for (const fromAmount of ['0', '0.000', '-5', 'abc', '1e3', '1.1234567890123456789', '1234567890123456789']) {
      await expect(
        updateTransfer(db, { userId: USER, transferId: same, fromAmount, price }),
        fromAmount,
      ).rejects.toThrow(ValidationError);
    }
    await expect(updateTransfer(db, { userId: USER, transferId: same, toAmount: '0', price })).rejects.toThrow(
      'toAmount must be greater than zero',
    );
    await expect(
      updateTransfer(db, { userId: USER, transferId: cross, fromAmount: '10', toAmount: '-1', price }),
    ).rejects.toThrow(ValidationError);
    await expect(
      updateTransfer(db, { userId: USER, transferId: same, fromAmount: '40', refAmount: '0', price }),
    ).rejects.toThrow('refAmount must be greater than zero');

    expect(calls).toHaveLength(0);
    expect([await account('a'), await account('b'), await account('pln'), await legs(same), await legs(cross)]).toEqual(
      before,
    );
  });

  it("refuses to move a leg to another user's account and leaves that account untouched", async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    await seedAccount('theirs', { user: 'u2', initial: '50' });
    await seedAccount('theirs2', { user: 'u2', initial: '50' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    const before = [await account('a'), await account('b'), await account('theirs'), await legs(transferId)];
    const { price } = pricing();

    await expect(
      updateTransfer(db, { userId: USER, transferId, fromAccountId: 'theirs', price }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      updateTransfer(db, { userId: USER, transferId, fromAccountId: 'theirs', toAccountId: 'theirs2', price }),
    ).rejects.toBeInstanceOf(NotFoundError);
    // The other user cannot edit the transfer into their own accounts either.
    await expect(
      updateTransfer(db, { userId: 'u2', transferId, fromAccountId: 'theirs', toAccountId: 'theirs2', price }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect([await account('a'), await account('b'), await account('theirs'), await legs(transferId)]).toEqual(before);
    expect(await account('theirs2')).toMatchObject({ c: '50', v: 0 });
  });

  it('restores an edited transfer with its edited amounts, accounts and day', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    await seedAccount('c', { initial: '0' });
    const transferId = await transfer('a', 'b', { refAmount: '30' });
    const price: Price = async (p) => p.amount;
    await updateTransfer(db, {
      userId: USER,
      transferId,
      toAccountId: 'c',
      fromAmount: '40',
      time: day('2026-02-10'),
      price,
    });

    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    expect([(await account('a'))!.c, (await account('b'))!.c, (await account('c'))!.c]).toEqual(['100', '0', '0']);
    expect(await history('c')).toEqual([]);
    await expect(updateTransfer(db, { userId: USER, transferId, note: 'x', price })).rejects.toThrow(
      'restore it first',
    );

    await setTransferTrashed(db, { userId: USER, transferId, trashed: false });
    expect([(await account('a'))!.c, (await account('b'))!.c, (await account('c'))!.c]).toEqual(['60', '0', '40']);
    expect(await history('a')).toEqual([{ date: '2026-02-10', amount: '60' }]);
    expect(await history('b')).toEqual([]);
    expect(await history('c')).toEqual([{ date: '2026-02-10', amount: '40' }]);
    await invariantsOk('a', 'b', 'c');
  });
});

describe('linkTransfer', () => {
  const ref = async (id: string) =>
    (await db.prepare('SELECT ref_amount r, transfer_id t FROM transactions WHERE id = ?').bind(id).first<{
      r: string;
      t: string | null;
    }>())!;
  const invariantsOk = async (...ids: string[]) => {
    for (const accountId of ids) expect((await checkInvariant(db, { accountId })).ok, accountId).toBe(true);
  };
  /** An expense of 30 on `a` and an income of 30 (ref 30) on `b`. */
  const pair = async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const expenseId = await buy('a', '30');
    const incomeId = await createTransaction(db, {
      userId: USER,
      accountId: 'b',
      type: 'income',
      amount: '30',
      refAmount: '30',
      time: day('2026-01-12'),
    });
    ledgerStats.attempts = 0;
    ledgerStats.writes = 0;
    return { expenseId, incomeId };
  };

  it('does not commit when the income changed behind the version, and retries with the new row', async () => {
    const { expenseId, incomeId } = await pair();
    let calls = 0;
    const price = async (p: { amount: string }) => {
      calls++;
      // A writer outside the ledger changes the income's ref amount and its balance without bumping the version.
      if (calls === 1) {
        await db.batch([
          db.prepare("UPDATE transactions SET ref_amount = '35' WHERE id = ?").bind(incomeId),
          db.prepare("UPDATE accounts SET ref_current_balance = '35' WHERE id = 'b'"),
        ]);
      }
      return new Big(p.amount).times(2).toFixed();
    };

    await linkTransfer(db, { userId: USER, expenseId, incomeId, price });

    expect(ledgerStats).toEqual({ attempts: 2, writes: 1 });
    expect(await ref(incomeId)).toMatchObject({ r: '60' });
    expect(await account('b')).toMatchObject({ c: '30', r: '60' });
    await invariantsOk('a', 'b');
  });

  it('re-checks the rows when one became a leg in between, and writes nothing', async () => {
    const { expenseId, incomeId } = await pair();
    const price = async (p: { amount: string }) => {
      await db.prepare("UPDATE transactions SET transfer_id = 'other' WHERE id = ?").bind(expenseId).run();
      return p.amount;
    };

    await expect(linkTransfer(db, { userId: USER, expenseId, incomeId, price })).rejects.toBeInstanceOf(ConflictError);

    expect(ledgerStats.writes).toBe(0);
    expect(await ref(incomeId)).toEqual({ r: '30', t: null });
    expect(await account('b')).toMatchObject({ c: '30', r: '30', v: 1 });
  });

  it('re-checks the rows when one was split in between, and writes nothing', async () => {
    const { expenseId, incomeId } = await pair();
    const price = async (p: { amount: string }) => {
      await db
        .prepare(
          "INSERT INTO transaction_splits (id, user_id, transaction_id, amount, position) VALUES ('s1', ?, ?, '30', 0)",
        )
        .bind(USER, incomeId)
        .run();
      return p.amount;
    };

    await expect(linkTransfer(db, { userId: USER, expenseId, incomeId, price })).rejects.toBeInstanceOf(
      ValidationError,
    );

    expect(ledgerStats.writes).toBe(0);
    expect(await ref(incomeId)).toEqual({ r: '30', t: null });
  });
});

describe('deleteTrashedTransfer', () => {
  const create = () =>
    createTransfer(db, {
      userId: USER,
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '30',
      toAmount: '30',
      refAmount: '30',
      time: day('2026-01-10'),
    });

  it('deletes both trashed legs and their tags without moving a balance', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    await buy('a', '10');
    const { transferId, fromTransactionId } = await create();
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO tags (id, user_id, name) VALUES ('t1', ?, 'trip')").bind(USER),
      db.prepare("INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, 't1')").bind(fromTransactionId),
    ]);
    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    const before = [await account('a'), await account('b'), await history('a'), await history('b')];

    await deleteTrashedTransfer(db, { userId: USER, transferId });
    expect([await account('a'), await account('b'), await history('a'), await history('b')]).toEqual(before);
    const left = await db
      .prepare('SELECT COUNT(*) n FROM transactions WHERE transfer_id = ?')
      .bind(transferId)
      .first<{ n: number }>();
    expect(left!.n).toBe(0);
    const tagged = await db
      .prepare('SELECT COUNT(*) n FROM transaction_tags WHERE transaction_id = ?')
      .bind(fromTransactionId)
      .first<{ n: number }>();
    expect(tagged!.n).toBe(0);
    await expect(deleteTrashedTransfer(db, { userId: USER, transferId })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("refuses a live transfer, an unknown one and another user's", async () => {
    await seedAccount('a');
    await seedAccount('b');
    const { transferId } = await create();
    await expect(deleteTrashedTransfer(db, { userId: USER, transferId })).rejects.toBeInstanceOf(ConflictError);
    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    await expect(deleteTrashedTransfer(db, { userId: 'u2', transferId })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteTrashedTransfer(db, { userId: USER, transferId: 'missing' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const count = await db.prepare('SELECT COUNT(*) n FROM transactions').first<{ n: number }>();
    expect(count!.n).toBe(2);
  });

  it('leaves the trash purge only the rows that are still there', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const gone = await create();
    const kept = await create();
    const plain = await buy('a', '10');
    await setTransferTrashed(db, { userId: USER, transferId: gone.transferId, trashed: true });
    await setTransferTrashed(db, { userId: USER, transferId: kept.transferId, trashed: true });
    await trashTransaction(db, { userId: USER, id: plain });
    await db.prepare('UPDATE transactions SET deleted_at = ?').bind(day('2026-01-01').getTime()).run();
    const before = [await account('a'), await account('b'), await history('a'), await history('b')];

    await deleteTrashedTransfer(db, { userId: USER, transferId: gone.transferId });
    const cutoff = day('2026-02-01');
    expect(await usersWithExpiredTrash(db, cutoff)).toEqual([USER]);
    // The other transfer's two legs and the plain row; the deleted transfer is not counted again.
    expect(await purgeTrash(db, { userId: USER, olderThan: cutoff })).toBe(3);
    expect(await usersWithExpiredTrash(db, cutoff)).toEqual([]);
    await expect(deleteTrashedTransfer(db, { userId: USER, transferId: kept.transferId })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect([await account('a'), await account('b'), await history('a'), await history('b')]).toEqual(before);
    await expect(deleteTrashedTransfer(db, { userId: USER, transferId: gone.transferId })).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it('is the only way to delete a trashed transfer: the bulk delete skips its legs', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '0' });
    const { transferId, fromTransactionId, toTransactionId } = await create();
    const plain = await buy('a', '10');
    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });
    await trashTransaction(db, { userId: USER, id: plain });

    const result = await deleteTrashedTransactions(db, {
      userId: USER,
      ids: [fromTransactionId, toTransactionId, plain],
    });
    expect(result).toEqual({ processed: 1, skipped: [fromTransactionId, toTransactionId] });
    const left = await db
      .prepare('SELECT id FROM transactions WHERE transfer_id = ? ORDER BY type')
      .bind(transferId)
      .all<{ id: string }>();
    expect(left.results.map((r) => r.id)).toEqual([fromTransactionId, toTransactionId]);

    await deleteTrashedTransfer(db, { userId: USER, transferId });
    const count = await db.prepare('SELECT COUNT(*) n FROM transactions').first<{ n: number }>();
    expect(count!.n).toBe(0);
    expect([(await account('a'))!.c, (await account('b'))!.c]).toEqual(['100', '0']);
  });
});

describe('payee and tags in the same batch as the row', () => {
  const seedLabels = () =>
    db.batch([
      db.prepare("INSERT INTO payees (id, user_id, name) VALUES ('p1', ?, 'Shop'), ('p2', ?, 'Cafe')").bind(USER, USER),
      db
        .prepare("INSERT INTO tags (id, user_id, name) VALUES ('t1', ?, 'one'), ('t2', ?, 'two'), ('t3', ?, 'three')")
        .bind(USER, USER, USER),
    ]);
  const labels = async (id: string) => ({
    payee: (await db.prepare('SELECT payee_id p FROM transactions WHERE id = ?').bind(id).first<{ p: string | null }>())
      ?.p,
    tags: (
      await db
        .prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ? ORDER BY tag_id')
        .bind(id)
        .all<{ tag_id: string }>()
    ).results.map((r) => r.tag_id),
  });
  const tagRows = async () => (await db.prepare('SELECT COUNT(*) n FROM transaction_tags').first<{ n: number }>())!.n;
  const txCount = async () => (await db.prepare('SELECT COUNT(*) n FROM transactions').first<{ n: number }>())!.n;

  /** A D1 whose every batch first loses the CAS: another writer bumps the account version just before it runs. */
  const losing = (times = Infinity): D1Database => {
    let left = times;
    return {
      prepare: (sql: string) => db.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        if (left-- > 0) await db.prepare('UPDATE accounts SET version = version + 1').run();
        return db.batch(statements);
      },
    } as unknown as D1Database;
  };

  it('writes the payee and the tags with the row on create', async () => {
    await seedAccount('a');
    await seedLabels();
    const id = await buy('a', '40', day('2026-01-10'), { payeeId: 'p1', tagIds: ['t1', 't2', 't1'] });
    expect(await labels(id)).toEqual({ payee: 'p1', tags: ['t1', 't2'] });
    expect((await account('a'))!.c).toBe('60');
  });

  it('leaves no row and no tags behind when every CAS loses on create', async () => {
    await seedAccount('a');
    await seedLabels();
    await expect(
      createTransaction(losing(), {
        userId: USER,
        accountId: 'a',
        type: 'expense',
        amount: '40',
        refAmount: '40',
        time: day('2026-01-10'),
        payeeId: 'p1',
        tagIds: ['t1'],
      }),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect(await txCount()).toBe(0);
    expect(await tagRows()).toBe(0);
  });

  it('writes the tags exactly once when only the first attempt loses', async () => {
    await seedAccount('a');
    await seedLabels();
    const id = await createTransaction(losing(1), {
      userId: USER,
      accountId: 'a',
      type: 'expense',
      amount: '40',
      refAmount: '40',
      time: day('2026-01-10'),
      payeeId: 'p1',
      tagIds: ['t1', 't2'],
    });
    expect(await labels(id)).toEqual({ payee: 'p1', tags: ['t1', 't2'] });
    expect(await txCount()).toBe(1);
  });

  it('changes row, payee and tags together on update, and clears them with null and []', async () => {
    await seedAccount('a');
    await seedLabels();
    const id = await buy('a', '40', day('2026-01-10'), { payeeId: 'p1', tagIds: ['t1'] });
    await updateTransaction(db, {
      userId: USER,
      id,
      amount: '10',
      refAmount: '10',
      payeeId: 'p2',
      tagIds: ['t2', 't3'],
    });
    expect(await labels(id)).toEqual({ payee: 'p2', tags: ['t2', 't3'] });
    expect((await account('a'))!.c).toBe('90');

    await updateTransaction(db, { userId: USER, id, note: 'only the note' });
    expect(await labels(id)).toEqual({ payee: 'p2', tags: ['t2', 't3'] });

    await updateTransaction(db, { userId: USER, id, payeeId: null, tagIds: [] });
    expect(await labels(id)).toEqual({ payee: null, tags: [] });
  });

  it('keeps the old payee, tags and balance when every CAS loses on update', async () => {
    await seedAccount('a');
    await seedLabels();
    const id = await buy('a', '40', day('2026-01-10'), { payeeId: 'p1', tagIds: ['t1'] });
    await expect(
      updateTransaction(losing(), {
        userId: USER,
        id,
        amount: '10',
        refAmount: '10',
        payeeId: 'p2',
        tagIds: ['t2'],
      }),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect(await labels(id)).toEqual({ payee: 'p1', tags: ['t1'] });
    expect((await account('a'))!.c).toBe('60');
  });

  it('replaces the tags exactly once when only the first update attempt loses', async () => {
    await seedAccount('a');
    await seedLabels();
    const id = await buy('a', '40', day('2026-01-10'), { tagIds: ['t1'] });
    await updateTransaction(losing(1), { userId: USER, id, tagIds: ['t2', 't3'] });
    expect(await labels(id)).toEqual({ payee: null, tags: ['t2', 't3'] });
  });

  it('moves a transaction to another account together with its labels', async () => {
    await seedAccount('a');
    await seedAccount('b');
    await seedLabels();
    const id = await buy('a', '40', day('2026-01-10'), { tagIds: ['t1'] });
    await updateTransaction(db, { userId: USER, id, accountId: 'b', payeeId: 'p1', tagIds: ['t2'] });
    expect(await labels(id)).toEqual({ payee: 'p1', tags: ['t2'] });
    expect(await account('b')).toMatchObject({ c: '60' });

    await expect(
      updateTransaction(losing(), { userId: USER, id, accountId: 'a', tagIds: ['t3'] }),
    ).rejects.toBeInstanceOf(ConcurrencyError);
    expect(await labels(id)).toEqual({ payee: 'p1', tags: ['t2'] });
  });

  it('prices a new amount through `price`, once, only when refAmount is absent', async () => {
    await seedAccount('a');
    const id = await buy('a', '40');
    const calls: unknown[] = [];
    const price = async (p: { currencyCode: string; amount: string; time: Date }) => {
      calls.push(p);
      return '123.45';
    };
    await updateTransaction(db, { userId: USER, id, amount: '10', price });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ currencyCode: 'USD', amount: '10', time: day('2026-01-10') });
    expect(await account('a')).toMatchObject({ c: '90', r: '-23.45' });
    await updateTransaction(db, { userId: USER, id, amount: '20', refAmount: '5', price });
    await updateTransaction(db, { userId: USER, id, note: 'x', price });
    expect(calls).toHaveLength(1);
  });

  it('sets labels on their own: replaces tags as a whole, clears with [], accepts transfer legs', async () => {
    await seedAccount('a');
    await seedAccount('b');
    await seedLabels();
    const id = await buy('a', '40', day('2026-01-10'), { tagIds: ['t1'] });
    await setTransactionLabels(db, { userId: USER, id, payeeId: 'p1', tagIds: ['t2', 't3'] });
    expect(await labels(id)).toEqual({ payee: 'p1', tags: ['t2', 't3'] });
    await setTransactionLabels(db, { userId: USER, id, tagIds: [] });
    expect(await labels(id)).toEqual({ payee: 'p1', tags: [] });
    await setTransactionLabels(db, { userId: USER, id, payeeId: null });
    expect(await labels(id)).toEqual({ payee: null, tags: [] });
    expect((await account('a'))!.c).toBe('60');

    const transfer = await createTransfer(db, {
      userId: USER,
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '10',
      toAmount: '10',
      refAmount: '10',
      time: day('2026-01-11'),
    });
    const leg = transfer.fromTransactionId;
    await setTransactionLabels(db, { userId: USER, id: leg, tagIds: ['t1'] });
    expect(await labels(leg)).toEqual({ payee: null, tags: ['t1'] });
    await expect(setTransactionLabels(db, { userId: 'other', id, tagIds: [] })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('abortUnless', () => {
  const marker = () => db.prepare("INSERT INTO payees (id, user_id, name) VALUES ('m', ?, 'marker')").bind(USER);
  const markers = async () => (await db.prepare('SELECT COUNT(*) n FROM payees').first<{ n: number }>())!.n;

  it('rolls back the whole batch when the guard fails, and writes everything when it holds', async () => {
    await seedAccount('a');
    const v = (await account('a'))!.v;
    await db.batch([abortUnless(db, whenVersionsHold(USER, new Map([['a', v]]))), marker()]);
    expect(await markers()).toBe(1);

    await db.prepare('DELETE FROM payees').run();
    const stale = db.batch([
      marker(),
      abortUnless(db, whenVersionsHold(USER, new Map([['a', v + 1]]))),
      db.prepare("INSERT INTO payees (id, user_id, name) VALUES ('n', ?, 'second')").bind(USER),
    ]);
    await expect(stale).rejects.toSatisfy(isBatchAbort);
    expect(await markers()).toBe(0);
  });

  it('refuses a version of an account the user does not own, and binds one parameter set for 40 accounts', async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `acc${i}`);
    for (const id of ids) await seedAccount(id);
    const versions = new Map(ids.map((id) => [id, 0]));
    const guard = whenVersionsHold(USER, versions);
    expect(guard.params).toHaveLength(3);
    await db.batch([abortUnless(db, guard), marker()]);
    expect(await markers()).toBe(1);

    await db.prepare('DELETE FROM payees').run();
    await expect(db.batch([abortUnless(db, whenVersionsHold('someone-else', versions)), marker()])).rejects.toSatisfy(
      isBatchAbort,
    );
    expect(await markers()).toBe(0);
  });

  it('does not treat another failure as an abort', async () => {
    const failing = db.batch([db.prepare('INSERT INTO payees (id, user_id, name) VALUES (NULL, NULL, NULL)')]);
    await expect(failing).rejects.not.toSatisfy(isBatchAbort);
  });
});

describe('importTransactions', () => {
  const row = (
    accountId: string,
    amount: string,
    extra: Partial<Parameters<typeof importTransactions>[1]['rows'][0]> = {},
  ) => ({
    accountId,
    type: 'expense' as const,
    amount,
    refAmount: amount,
    time: day('2026-01-10'),
    categoryId: null,
    payeeId: null,
    newPayee: null,
    tagIds: [],
    newTags: [],
    note: null,
    ...extra,
  });
  const run = (
    rows: Parameters<typeof importTransactions>[1]['rows'],
    extra: { database?: D1Database; newPayees?: string[]; newTags?: string[] } = {},
  ) =>
    importTransactions(extra.database ?? db, {
      userId: USER,
      rows,
      newPayees: extra.newPayees ?? [],
      newTags: extra.newTags ?? [],
    });
  const count = async (table: string) =>
    (await db.prepare(`SELECT COUNT(*) n FROM ${table}`).first<{ n: number }>())!.n;
  const losing = (times: number): D1Database => {
    let left = times;
    return {
      prepare: (sql: string) => db.prepare(sql),
      batch: async (statements: D1PreparedStatement[]) => {
        if (left-- > 0) await db.prepare('UPDATE accounts SET version = version + 1').run();
        return db.batch(statements);
      },
    } as unknown as D1Database;
  };

  beforeEach(async () => {
    await db.batch([
      db.prepare('DELETE FROM import_batches'),
      db.prepare('DELETE FROM transaction_tags'),
      db.prepare("INSERT INTO payees (id, user_id, name) VALUES ('p1', 'u1', 'Shop')"),
      db.prepare("INSERT INTO tags (id, user_id, name) VALUES ('t1', 'u1', 'one')"),
    ]);
  });

  it('writes rows, labels, batch and balances for several accounts, rebuilding each history once', async () => {
    await seedAccount('a', { initial: '100' });
    await seedAccount('b', { initial: '50' });
    await seedAccount('c', { currency: 'PLN', initial: '10', refInitial: '3' });
    const { batchId, ids } = await run(
      [
        row('a', '0.10', { payeeId: 'p1', tagIds: ['t1'] }),
        row('a', '0.20', { newPayee: 'Cafe', newTags: ['fresh'] }),
        row('b', '5', { type: 'income', refAmount: '5', newPayee: 'cafe', newTags: ['FRESH', 'one-more'] }),
        row('c', '10', { refAmount: '2.5' }),
      ],
      { newPayees: ['Cafe'], newTags: ['fresh', 'one-more'] },
    );
    expect(ids).toHaveLength(4);
    expect(await account('a')).toEqual({ c: '99.7', r: '99.7', v: 1 });
    expect(await account('b')).toEqual({ c: '55', r: '55', v: 1 });
    expect(await account('c')).toEqual({ c: '0', r: '0.5', v: 1 });
    expect(await history('a')).toEqual([{ date: '2026-01-10', amount: '99.7' }]);
    expect(await history('c')).toEqual([{ date: '2026-01-10', amount: '0.5' }]);
    for (const accountId of ['a', 'b', 'c']) expect((await checkInvariant(db, { accountId })).ok).toBe(true);

    const payees = (await db.prepare('SELECT name FROM payees ORDER BY name').all<{ name: string }>()).results;
    expect(payees.map((p) => p.name)).toEqual(['Cafe', 'Shop']);
    const tags = (await db.prepare('SELECT name FROM tags ORDER BY name').all<{ name: string }>()).results;
    expect(tags.map((t) => t.name)).toEqual(['fresh', 'one', 'one-more']);
    const cafe = await db.prepare("SELECT id FROM payees WHERE name = 'Cafe'").first<{ id: string }>();
    const used = await db.prepare('SELECT id, payee_id, currency_code FROM transactions ORDER BY id').all<{
      id: string;
      payee_id: string | null;
      currency_code: string;
    }>();
    expect(used.results.filter((t) => t.payee_id === cafe!.id)).toHaveLength(2);
    expect(used.results.find((t) => t.id === ids[3])!.currency_code).toBe('PLN');
    expect(
      (await db.prepare('SELECT tag_id FROM transaction_tags WHERE transaction_id = ?').bind(ids[2]).all()).results,
    ).toHaveLength(2);
    expect(await count('transaction_tags')).toBe(4);
    expect(await db.prepare('SELECT row_count n FROM import_batches WHERE id = ?').bind(batchId).first()).toEqual({
      n: 4,
    });
    expect(await count('import_batch_transactions')).toBe(4);
    expect(ledgerStats).toEqual({ attempts: 1, writes: 1 });
  });

  it('reuses a payee that exists by name instead of failing or duplicating it', async () => {
    await seedAccount('a');
    await run([row('a', '1', { newPayee: 'Shop' })], { newPayees: ['Shop'] });
    expect(await count('payees')).toBe(1);
    const tx = await db.prepare('SELECT payee_id p FROM transactions').first<{ p: string }>();
    expect(tx!.p).toBe('p1');
  });

  it('writes nothing when one row fails inside the batch', async () => {
    await seedAccount('a');
    await seedAccount('b');
    await expect(
      run(
        [row('a', '1', { newPayee: 'Cafe', newTags: ['fresh'] }), row('b', '2'), row('a', '3', { categoryId: 'nope' })],
        { newPayees: ['Cafe'], newTags: ['fresh'] },
      ),
    ).rejects.toThrow();
    expect(await count('transactions')).toBe(0);
    expect(await count('payees')).toBe(1);
    expect(await count('tags')).toBe(1);
    expect(await count('transaction_tags')).toBe(0);
    expect(await count('import_batches')).toBe(0);
    expect(await count('import_batch_transactions')).toBe(0);
    expect(await account('a')).toEqual({ c: '100', r: '100', v: 0 });
    expect(await account('b')).toEqual({ c: '100', r: '100', v: 0 });
    expect(await history('a')).toEqual([]);
  });

  it('plans again when the first attempt loses a race, and gives up when every one does', async () => {
    await seedAccount('a');
    await run([row('a', '1')], { database: losing(1) });
    expect(await count('transactions')).toBe(1);
    expect(await account('a')).toEqual({ c: '99', r: '99', v: 2 });
    expect(ledgerStats).toEqual({ attempts: 2, writes: 1 });

    await expect(run([row('a', '1')], { database: losing(Infinity) })).rejects.toBeInstanceOf(ConcurrencyError);
    expect(await count('transactions')).toBe(1);
    expect(await count('import_batches')).toBe(1);
  });

  it('accepts 500 rows and refuses 501', async () => {
    await seedAccount('a', { initial: '1000' });
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => row('a', '1', { time: day('2026-02-01'), note: `r${i}` }));
    await run(rows(MAX_IMPORT_ROWS));
    expect(await count('transactions')).toBe(500);
    expect(await account('a')).toEqual({ c: '500', r: '500', v: 1 });
    await expect(run(rows(MAX_IMPORT_ROWS + 1))).rejects.toBeInstanceOf(ValidationError);
    await expect(run([])).rejects.toBeInstanceOf(ValidationError);
    expect(await count('transactions')).toBe(500);
  });

  it('refuses an account of another user', async () => {
    await seedAccount('a', { user: 'other' });
    await expect(run([row('a', '1')])).rejects.toBeInstanceOf(NotFoundError);
    expect(await count('transactions')).toBe(0);
  });
});

describe('groups left too small by a permanent delete', () => {
  const OTHER = 'u2';
  const group = (id: string, user: string, members: readonly string[]) =>
    db.batch([
      db.prepare("INSERT INTO transaction_groups (id, user_id, name) VALUES (?, ?, 'trip')").bind(id, user),
      ...members.map((m) =>
        db.prepare('INSERT INTO transaction_group_items (transaction_id, group_id) VALUES (?, ?)').bind(m, id),
      ),
    ]);
  const groupIds = async () =>
    (await db.prepare('SELECT id FROM transaction_groups ORDER BY id').all<{ id: string }>()).results.map((r) => r.id);
  const trashAll = (ids: readonly string[]) => trashTransactions(db, { userId: USER, ids });

  beforeEach(async () => {
    await seedAccount('a');
    await seedAccount('o', { user: OTHER });
  });

  it('deleteTrashedTransactions dissolves a group down to 1 member, keeps one with 2 (a trashed one counts)', async () => {
    const [x1, x2, y1, y2, y3] = [
      await buy('a', '1'),
      await buy('a', '2'),
      await buy('a', '3'),
      await buy('a', '4'),
      await buy('a', '5'),
    ];
    await group('g-small', USER, [x1!, x2!]);
    await group('g-big', USER, [y1!, y2!, y3!]);
    await trashAll([x1!, y1!]);

    await deleteTrashedTransactions(db, { userId: USER, ids: [x1!, y1!] });

    expect(await groupIds()).toEqual(['g-big']);
    const items = await db.prepare('SELECT COUNT(*) n FROM transaction_group_items').first<{ n: number }>();
    expect(items!.n).toBe(2);
    const survivor = await db
      .prepare('SELECT COUNT(*) n FROM transactions WHERE id = ?')
      .bind(x2!)
      .first<{ n: number }>();
    expect(survivor!.n).toBe(1);
  });

  it('purgeTrash dissolves a group left with 1 member', async () => {
    const [x1, x2] = [await buy('a', '1'), await buy('a', '2')];
    await group('g', USER, [x1!, x2!]);
    await trashAll([x1!]);

    expect(await purgeTrash(db, { userId: USER, olderThan: new Date(Date.now() + 1000) })).toBe(1);
    expect(await groupIds()).toEqual([]);
  });

  it('deleteTrashedTransfer dissolves a group that held a leg', async () => {
    await seedAccount('b', { initial: '0' });
    const { transferId, fromTransactionId } = await createTransfer(db, {
      userId: USER,
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '30',
      toAmount: '30',
      refAmount: '30',
      time: day('2026-01-10'),
    });
    const other = await buy('a', '1');
    await group('g', USER, [fromTransactionId, other!]);
    await setTransferTrashed(db, { userId: USER, transferId, trashed: true });

    await deleteTrashedTransfer(db, { userId: USER, transferId });
    expect(await groupIds()).toEqual([]);
  });

  it("never touches another user's groups", async () => {
    const [x1, x2] = [await buy('a', '1'), await buy('a', '2')];
    const stray = await createTransaction(db, {
      userId: OTHER,
      accountId: 'o',
      type: 'expense',
      amount: '1',
      refAmount: '1',
      time: day('2026-01-10'),
    });
    await group('g-mine', USER, [x1!, x2!]);
    await group('g-theirs', OTHER, [stray!]);
    await trashAll([x1!]);

    await purgeTrash(db, { userId: USER, olderThan: new Date(Date.now() + 1000) });
    expect(await groupIds()).toEqual(['g-theirs']);
  });
});
