import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

const db = env.DB;
const day = new Date('2026-01-10T12:00:00.000Z');

async function seedAccount(id: string, userId: string, initial = '0') {
  await db
    .prepare(
      `INSERT INTO accounts (id, user_id, name, currency_code, initial_balance, ref_initial_balance,
                             current_balance, ref_current_balance)
       VALUES (?, ?, 'acc', 'USD', ?, ?, ?, ?)`,
    )
    .bind(id, userId, initial, initial, initial, initial)
    .run();
}
const balance = async (id: string) =>
  (await db.prepare('SELECT current_balance b FROM accounts WHERE id = ?').bind(id).first<{ b: string }>())!.b;

beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM balances'),
    db.prepare('DELETE FROM transactions'),
    db.prepare('DELETE FROM accounts'),
    db.prepare('DELETE FROM currencies'),
  ]);
  await db.prepare("INSERT INTO currencies (code, name) VALUES ('USD', 'US Dollar')").run();
});

describe('LedgerDO', () => {
  it('serializes concurrent writes of one user: nothing lost and no CAS retries', async () => {
    await seedAccount('a', 'alice');
    const ledger = env.LEDGER.getByName('alice');
    const before = await ledger.stats();

    await Promise.all(
      Array.from({ length: 40 }, () =>
        ledger.createTransaction({ accountId: 'a', type: 'income', amount: '1.1', refAmount: '1.1', time: day }),
      ),
    );

    expect(await balance('a')).toBe('44');
    const after = await ledger.stats();
    expect(after.writes - before.writes).toBe(40);
    expect(after.attempts - before.attempts).toBe(40);
    const count = await db.prepare('SELECT COUNT(*) c FROM transactions').first<{ c: number }>();
    expect(count!.c).toBe(40);
  });

  it('runs trash, restore and transfer through the same queue', async () => {
    await seedAccount('a', 'alice', '100');
    await seedAccount('b', 'alice', '0');
    const ledger = env.LEDGER.getByName('alice');

    const id = await ledger.createTransaction({
      accountId: 'a',
      type: 'expense',
      amount: '30',
      refAmount: '30',
      time: day,
    });
    await ledger.trashTransaction(id);
    expect(await balance('a')).toBe('100');
    await ledger.restoreTransaction(id);
    expect(await balance('a')).toBe('70');

    await ledger.createTransfer({
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '20',
      toAmount: '20',
      refAmount: '20',
      time: day,
    });
    expect(await balance('a')).toBe('50');
    expect(await balance('b')).toBe('20');
  });

  it("cannot write to another user's account", async () => {
    await seedAccount('bobs', 'bob', '10');
    const alice = env.LEDGER.getByName('alice');
    const attempt = alice.createTransaction({
      accountId: 'bobs',
      type: 'expense',
      amount: '5',
      refAmount: '5',
      time: day,
    });
    const [outcome] = await Promise.allSettled([attempt]);
    expect(outcome.status).toBe('rejected');
    expect(await balance('bobs')).toBe('10');
  });

  it('keeps the queue alive after a failed operation', async () => {
    await seedAccount('a', 'alice');
    const ledger = env.LEDGER.getByName('alice');
    const [bad, good] = await Promise.allSettled([
      ledger.createTransaction({ accountId: 'a', type: 'expense', amount: '-1', refAmount: '1', time: day }),
      ledger.createTransaction({ accountId: 'a', type: 'income', amount: '5', refAmount: '5', time: day }),
    ]);
    expect(bad.status).toBe('rejected');
    expect(good.status).toBe('fulfilled');
    expect(await balance('a')).toBe('5');
  });

  it('lets two users write in parallel without touching each other', async () => {
    await seedAccount('a', 'alice');
    await seedAccount('b', 'bob');
    await Promise.all([
      env.LEDGER.getByName('alice').createTransaction({
        accountId: 'a',
        type: 'income',
        amount: '7',
        refAmount: '7',
        time: day,
      }),
      env.LEDGER.getByName('bob').createTransaction({
        accountId: 'b',
        type: 'income',
        amount: '9',
        refAmount: '9',
        time: day,
      }),
    ]);
    expect(await balance('a')).toBe('7');
    expect(await balance('b')).toBe('9');
  });
});
