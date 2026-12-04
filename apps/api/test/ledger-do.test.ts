import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

const db = env.DB;
const day = new Date('2026-01-10T12:00:00.000Z');

async function seedAccount(id: string, userId: string, initial = '0', currency = 'USD') {
  await db
    .prepare(
      `INSERT INTO accounts (id, user_id, name, currency_code, initial_balance, ref_initial_balance,
                             current_balance, ref_current_balance)
       VALUES (?, ?, 'acc', ?, ?, ?, ?, ?)`,
    )
    .bind(id, userId, currency, initial, initial, initial, initial)
    .run();
}
const balance = async (id: string) =>
  (await db.prepare('SELECT current_balance b FROM accounts WHERE id = ?').bind(id).first<{ b: string }>())!.b;

beforeEach(async () => {
  await db.batch([
    db.prepare('DELETE FROM balances'),
    db.prepare('DELETE FROM transactions'),
    db.prepare('DELETE FROM accounts'),
    db.prepare('DELETE FROM exchange_rates'),
    db.prepare('DELETE FROM user_settings'),
    db.prepare('DELETE FROM currencies'),
  ]);
  await db
    .prepare("INSERT INTO currencies (code, name) VALUES ('USD', 'US Dollar'), ('EUR', 'Euro'), ('PLN', 'Zloty')")
    .run();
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

  it('runs transfer edits and deletes through the same queue: no CAS retries under parallel load', async () => {
    await seedAccount('a', 'alice', '100');
    await seedAccount('b', 'alice', '0');
    const ledger = env.LEDGER.getByName('alice');
    const { transferId } = await ledger.createTransfer({
      fromAccountId: 'a',
      toAccountId: 'b',
      fromAmount: '1',
      toAmount: '1',
      time: day,
    });
    const before = await ledger.stats();

    await Promise.all([
      ...Array.from({ length: 10 }, (_, i) =>
        ledger.updateTransfer(transferId, { fromAmount: String(i + 2), refAmount: String(i + 2) }),
      ),
      ...Array.from({ length: 10 }, () =>
        ledger.createTransaction({ accountId: 'b', type: 'income', amount: '1', refAmount: '1', time: day }),
      ),
    ]);
    const after = await ledger.stats();
    expect(after.writes - before.writes).toBe(20);
    expect(after.attempts - before.attempts).toBe(20);
    expect(await balance('a')).toBe('89');
    expect(await balance('b')).toBe('21');

    await ledger.setTransferTrashed(transferId, true);
    await ledger.deleteTransfer(transferId);
    expect(await balance('a')).toBe('100');
    expect(await balance('b')).toBe('10');
    const legs = await db.prepare('SELECT COUNT(*) c FROM transactions WHERE transfer_id = ?').bind(transferId).first();
    expect(legs).toEqual({ c: 0 });
  });

  it('prices a transfer inside the queue when no refAmount is sent', async () => {
    await db.batch([
      db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'PLN')"),
      db.prepare(
        `INSERT INTO exchange_rates (base_code, quote_code, date, rate)
         VALUES ('EUR', 'USD', '2026-01-10', '1.25'), ('EUR', 'PLN', '2026-01-10', '4.5')`,
      ),
    ]);
    await seedAccount('a', 'alice', '100');
    await seedAccount('e', 'alice', '0', 'EUR');
    const ledger = env.LEDGER.getByName('alice');

    const { transferId } = await ledger.createTransfer({
      fromAccountId: 'a',
      toAccountId: 'e',
      fromAmount: '10',
      toAmount: '8',
      time: day,
    });
    const { results } = await db
      .prepare('SELECT ref_amount r FROM transactions WHERE transfer_id = ?')
      .bind(transferId)
      .all<{ r: string }>();
    // 10 USD at 4.5 / 1.25 = 3.6 PLN per USD.
    expect(results.map((row) => row.r)).toEqual(['36', '36']);

    await ledger.updateTransfer(transferId, { fromAmount: '20', toAmount: '16' });
    const edited = await db
      .prepare('SELECT ref_amount r FROM transactions WHERE transfer_id = ?')
      .bind(transferId)
      .all<{ r: string }>();
    expect(edited.results.map((row) => row.r)).toEqual(['72', '72']);
  });

  describe('credit limit', () => {
    const limits = (id: string) =>
      db
        .prepare('SELECT credit_limit l, ref_credit_limit r, version v FROM accounts WHERE id = ?')
        .bind(id)
        .first<{ l: string; r: string; v: number }>();

    beforeEach(async () => {
      await db
        .prepare(
          `INSERT INTO exchange_rates (base_code, quote_code, date, rate)
           VALUES ('EUR', 'USD', '2026-01-10', '1.25'), ('EUR', 'PLN', '2026-01-10', '4.5')`,
        )
        .run();
    });

    it('sets the limit and prices it in the base currency at the latest rate, leaving the version alone', async () => {
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'PLN')").run();
      await seedAccount('a', 'alice', '0');
      await env.LEDGER.getByName('alice').setCreditLimit({ accountId: 'a', creditLimit: '100' });
      // 100 USD at 4.5 / 1.25 = 3.6 PLN per USD.
      expect(await limits('a')).toEqual({ l: '100', r: '360', v: 0 });
    });

    it('runs after a revaluation that started first, so the mirror follows the new limit in the new base', async () => {
      await seedAccount('a', 'alice', '0');
      await env.LEDGER.getByName('alice').setCreditLimit({ accountId: 'a', creditLimit: '100' });
      expect(await limits('a')).toMatchObject({ l: '100', r: '100' });

      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'PLN')").run();
      const ledger = env.LEDGER.getByName('alice');
      await Promise.all([ledger.revalue(), ledger.setCreditLimit({ accountId: 'a', creditLimit: '200' })]);
      expect(await limits('a')).toMatchObject({ l: '200', r: '720' });
    });

    it('keeps the old base-currency limit when a revaluation finds no rate', async () => {
      await seedAccount('a', 'alice', '0', 'USD');
      const ledger = env.LEDGER.getByName('alice');
      await ledger.setCreditLimit({ accountId: 'a', creditLimit: '100' });
      await db.prepare("INSERT INTO currencies (code, name, decimals) VALUES ('JPY', 'Yen', 0)").run();
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'JPY')").run();
      const result = await ledger.revalue();
      expect(result).toEqual({ accounts: 1, skipped: 2 });
      expect(await limits('a')).toMatchObject({ l: '100', r: '100' });
    });

    it("refuses another user's account and a missing rate", async () => {
      await seedAccount('bobs', 'bob', '0');
      const alice = env.LEDGER.getByName('alice');
      const [foreign] = await Promise.allSettled([alice.setCreditLimit({ accountId: 'bobs', creditLimit: '5' })]);
      expect(foreign).toMatchObject({ status: 'rejected', reason: { name: 'NotFoundError' } });

      await db.prepare("INSERT INTO currencies (code, name, decimals) VALUES ('JPY', 'Yen', 0)").run();
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'JPY')").run();
      await seedAccount('a', 'alice', '0', 'USD');
      const [noRate] = await Promise.allSettled([alice.setCreditLimit({ accountId: 'a', creditLimit: '5' })]);
      expect(noRate).toMatchObject({ status: 'rejected', reason: { name: 'ValidationError' } });
      expect(await limits('bobs')).toMatchObject({ l: '0', r: '0' });
      expect(await limits('a')).toMatchObject({ l: '0', r: '0' });
    });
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
