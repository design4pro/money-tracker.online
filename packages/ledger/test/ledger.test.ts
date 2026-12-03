import Big from 'big.js';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  adjustBalance,
  applyRevalue,
  checkInvariant,
  ConcurrencyError,
  createTransaction,
  createTransfer,
  deleteTrashedTransactions,
  ledgerStats,
  NotFoundError,
  purgeTrash,
  setTransferTrashed,
  restoreTransaction,
  restoreTransactions,
  trashTransaction,
  trashTransactions,
  updateTransaction,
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
    db.prepare('DELETE FROM balances'),
    db.prepare('DELETE FROM transactions'),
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
      refAmounts: { [spend]: '40', [earn]: '160', [planned]: '20' },
    });

    const row = await db
      .prepare('SELECT current_balance c, ref_current_balance r, ref_initial_balance i FROM accounts WHERE id = ?')
      .bind('eur')
      .first<{ c: string; r: string; i: string }>();
    // 400 - 40 + 160; the planned row does not count and the account's own balance is unchanged.
    expect(row).toEqual({ c: '130', r: '520', i: '400' });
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
});
