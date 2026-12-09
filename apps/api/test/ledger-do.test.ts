import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LedgerDO } from '../src/ledger-do';
import { CHANGE_KEY, type ChangeRecord } from '../src/lib/base-currency';
import { getDb } from '../src/lib/db';
import { assertOwnTags } from '../src/lib/ownership';
import { parseBackup } from '../src/lib/restore';
import { BACKUP_FORMAT, BACKUP_VERSION } from '../src/lib/user-data';
import { finishChange, resetLedger } from './helpers';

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
  await resetLedger('alice', 'bob');
  await db.batch([
    db.prepare('DELETE FROM import_batches'),
    db.prepare('DELETE FROM balances'),
    db.prepare('DELETE FROM transactions'),
    db.prepare('DELETE FROM payees'),
    db.prepare('DELETE FROM tags'),
    db.prepare('DELETE FROM categories'),
    db.prepare('DELETE FROM accounts'),
    db.prepare('DELETE FROM exchange_rates'),
    db.prepare('DELETE FROM user_settings'),
    db.prepare('DELETE FROM currencies'),
  ]);
  await db
    .prepare("INSERT INTO currencies (code, name) VALUES ('USD', 'US Dollar'), ('EUR', 'Euro'), ('PLN', 'Zloty')")
    .run();
});

// A change a test leaves running would keep its alarm firing after the test, so every test ends with none.
afterEach(() => resetLedger('alice', 'bob'));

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

  describe('account delete and metadata', () => {
    const row = (id: string) =>
      db.prepare('SELECT name, status FROM accounts WHERE id = ?').bind(id).first<{ name: string; status: string }>();

    it('deletes an account only after a revaluation queued before it has run', async () => {
      await seedAccount('a', 'alice', '0');
      const ledger = env.LEDGER.getByName('alice');
      const [changed, removed] = await Promise.all([
        ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' }),
        ledger.removeAccount('a'),
      ]);
      expect(changed).toMatchObject({ ok: true, status: { state: 'running', accountsTotal: 1 } });
      expect(removed).toEqual({ ok: true });
      await finishChange('alice');
      expect(await ledger.baseCurrencyChange()).toMatchObject({ state: 'done', accountsDone: 1, skipped: 0 });
      expect(await row('a')).toBeNull();
    });

    it('refuses an account with transactions, trashed ones included, and reports the count', async () => {
      await seedAccount('a', 'alice', '0');
      const ledger = env.LEDGER.getByName('alice');
      const id = await ledger.createTransaction({
        accountId: 'a',
        type: 'income',
        amount: '1',
        refAmount: '1',
        time: day,
      });
      await ledger.trashTransaction(id);
      expect(await ledger.removeAccount('a')).toEqual({ ok: false, error: 'account_has_transactions', count: 1 });
      expect(await row('a')).not.toBeNull();
    });

    it("does not delete another user's account", async () => {
      await seedAccount('bobs', 'bob', '0');
      expect(await env.LEDGER.getByName('alice').removeAccount('bobs')).toEqual({ ok: false, error: 'not_found' });
      expect(await row('bobs')).not.toBeNull();
    });

    it('updates metadata in the queue and reports a missing or foreign account', async () => {
      await seedAccount('a', 'alice', '0');
      await seedAccount('bobs', 'bob', '0');
      const ledger = env.LEDGER.getByName('alice');
      expect(await ledger.updateAccountFields('a', { name: 'Renamed', status: 'archived' })).toBe(true);
      expect(await row('a')).toEqual({ name: 'Renamed', status: 'archived' });
      expect(await ledger.updateAccountFields('bobs', { name: 'x' })).toBe(false);
      expect(await row('bobs')).toMatchObject({ name: 'acc' });
    });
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

    it('ends with the new limit priced in the new base when it runs alongside a revaluation', async () => {
      await seedAccount('a', 'alice', '0');
      await env.LEDGER.getByName('alice').setCreditLimit({ accountId: 'a', creditLimit: '100' });
      expect(await limits('a')).toMatchObject({ l: '100', r: '100' });

      const ledger = env.LEDGER.getByName('alice');
      await Promise.all([
        ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' }),
        ledger.setCreditLimit({ accountId: 'a', creditLimit: '200' }),
      ]);
      await finishChange('alice');
      expect(await limits('a')).toMatchObject({ l: '200', r: '720' });
    });

    it('keeps the old base-currency limit when a revaluation finds no rate', async () => {
      await seedAccount('a', 'alice', '0', 'USD');
      const ledger = env.LEDGER.getByName('alice');
      await ledger.setCreditLimit({ accountId: 'a', creditLimit: '100' });
      await db.prepare("INSERT INTO currencies (code, name, decimals) VALUES ('JPY', 'Yen', 0)").run();
      await ledger.changeBaseCurrency({ baseCurrencyCode: 'JPY' });
      await finishChange('alice');
      expect(await ledger.baseCurrencyChange()).toMatchObject({ state: 'done', accountsDone: 1, skipped: 2 });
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

  describe('saving a transaction', () => {
    const refOf = async (id: string) =>
      (await db.prepare('SELECT ref_amount r FROM transactions WHERE id = ?').bind(id).first<{ r: string }>())!.r;
    const rates = () =>
      db.batch([
        db.prepare(
          `INSERT INTO exchange_rates (base_code, quote_code, date, rate)
           VALUES ('EUR', 'USD', '2026-01-10', '1.25'), ('EUR', 'PLN', '2026-01-10', '4.5')`,
        ),
      ]);
    const switchBase = (ledger: ReturnType<typeof env.LEDGER.getByName>) =>
      ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' });
    const seedLabels = () =>
      db.batch([
        db.prepare("INSERT INTO payees (id, user_id, name) VALUES ('p-a', 'alice', 'Shop'), ('p-b', 'bob', 'Theirs')"),
        db.prepare(
          "INSERT INTO tags (id, user_id, name) VALUES ('t-a', 'alice', 'one'), ('t-a2', 'alice', 'two'), ('t-b', 'bob', 'theirs')",
        ),
        db.prepare(
          "INSERT INTO categories (id, user_id, name, type, color) VALUES ('c-b', 'bob', 'Theirs', 'expense', '#000000')",
        ),
      ]);
    const count = async (table: string) =>
      (await db.prepare(`SELECT COUNT(*) n FROM ${table}`).first<{ n: number }>())!.n;

    it('prices a new transaction in the base currency that is current after a queued revaluation', async () => {
      await rates();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      const [, id] = await Promise.all([
        switchBase(ledger),
        ledger.createTransaction({ accountId: 'a', type: 'expense', amount: '10', time: day }),
      ]);
      await finishChange('alice');
      expect(await refOf(id)).toBe('36');
    });

    it('prices an edited amount inside the queue as well', async () => {
      await rates();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      const id = await ledger.createTransaction({ accountId: 'a', type: 'expense', amount: '10', time: day });
      expect(await refOf(id)).toBe('10');
      await Promise.all([switchBase(ledger), ledger.updateTransaction({ id, amount: '20' })]);
      await finishChange('alice');
      expect(await refOf(id)).toBe('72');
    });

    it('prices the opening balance and credit limit of a new account inside the queue', async () => {
      await rates();
      await db
        .prepare("INSERT INTO accounts (id, user_id, name, currency_code) VALUES ('x', 'alice', 'x', 'USD')")
        .run();
      const ledger = env.LEDGER.getByName('alice');
      const [, id] = await Promise.all([
        switchBase(ledger),
        ledger.createAccount({
          name: 'New',
          currencyCode: 'USD',
          category: 'general',
          initialBalance: '100',
          creditLimit: '50',
          excludeFromStats: false,
        }),
      ]);
      await finishChange('alice');
      const row = await db
        .prepare('SELECT ref_initial_balance i, ref_current_balance c, ref_credit_limit l FROM accounts WHERE id = ?')
        .bind(id)
        .first();
      expect(row).toEqual({ i: '360', c: '360', l: '180' });
    });

    it('prices an adjustment inside the queue', async () => {
      await rates();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      const [, id] = await Promise.all([
        switchBase(ledger),
        ledger.adjustBalance({
          accountId: 'a',
          expectedBalance: '100',
          type: 'income',
          amount: '10',
          time: day,
          note: null,
        }),
      ]);
      await finishChange('alice');
      expect(await refOf(id)).toBe('36');
    });

    it('writes payee and tags with the row, and attempts equal writes under parallel saves with tags', async () => {
      await seedAccount('a', 'alice');
      await seedLabels();
      const ledger = env.LEDGER.getByName('alice');
      const before = await ledger.stats();
      await Promise.all(
        Array.from({ length: 20 }, () =>
          ledger.createTransaction({
            accountId: 'a',
            type: 'income',
            amount: '1',
            refAmount: '1',
            time: day,
            payeeId: 'p-a',
            tagIds: ['t-a', 't-a2'],
          }),
        ),
      );
      const after = await ledger.stats();
      expect(after.writes - before.writes).toBe(20);
      expect(after.attempts - before.attempts).toBe(20);
      expect(await count('transaction_tags')).toBe(40);
      expect(await balance('a')).toBe('20');
    });

    it("refuses another user's category, payee and tag with NotFoundError and writes nothing", async () => {
      await seedAccount('a', 'alice');
      await seedLabels();
      const ledger = env.LEDGER.getByName('alice');
      const base = { accountId: 'a', type: 'expense' as const, amount: '5', refAmount: '5', time: day };
      const id = await ledger.createTransaction(base);
      const attempts = await Promise.allSettled([
        ledger.createTransaction({ ...base, categoryId: 'c-b' }),
        ledger.createTransaction({ ...base, payeeId: 'p-b' }),
        ledger.createTransaction({ ...base, tagIds: ['t-a', 't-b'] }),
        ledger.createTransaction({ ...base, tagIds: ['nope'] }),
        ledger.updateTransaction({ id, categoryId: 'c-b' }),
        ledger.updateTransaction({ id, payeeId: 'p-b' }),
        ledger.updateTransaction({ id, tagIds: ['t-b'] }),
        ledger.setTransactionLabels(id, { payeeId: 'p-b' }),
        ledger.setTransactionLabels(id, { tagIds: ['t-b'] }),
      ]);
      for (const attempt of attempts)
        expect(attempt).toMatchObject({ status: 'rejected', reason: { name: 'NotFoundError' } });
      expect(await count('transactions')).toBe(1);
      expect(await count('transaction_tags')).toBe(0);
      expect(await balance('a')).toBe('-5');
    });

    it('refuses a new amount while the transaction has splits, and reports it as a result', async () => {
      await seedAccount('a', 'alice');
      const ledger = env.LEDGER.getByName('alice');
      const id = await ledger.createTransaction({
        accountId: 'a',
        type: 'expense',
        amount: '10',
        refAmount: '10',
        time: day,
      });
      expect(await ledger.setSplits(id, [{ amount: '4' }, { amount: '6' }])).toMatchObject({ ok: true });
      expect(await ledger.updateTransaction({ id, amount: '11' })).toEqual({
        ok: false,
        error: 'transaction_has_splits',
      });
      expect(await ledger.updateTransaction({ id, note: 'fine' })).toEqual({ ok: true });
      expect(await ledger.setSplits(id, [{ amount: '4' }, { amount: '5' }])).toEqual({
        ok: false,
        error: 'splits_total_mismatch',
        expected: '10',
        actual: '9',
      });
      expect(await balance('a')).toBe('-10');
    });
  });

  describe('importing many rows', () => {
    const rates = () =>
      db.prepare(
        `INSERT INTO exchange_rates (base_code, quote_code, date, rate)
         VALUES ('EUR', 'USD', '2026-01-10', '1.25'), ('EUR', 'PLN', '2026-01-10', '4.5')`,
      );
    const row = (n: number, extra: Record<string, unknown> = {}) => ({
      row: n + 2,
      accountId: 'a',
      type: 'expense' as const,
      amount: '10',
      time: day,
      categoryId: null,
      payeeId: null,
      newPayee: null,
      tagIds: [],
      newTags: [],
      note: null,
      ...extra,
    });
    const count = async (table: string) =>
      (await db.prepare(`SELECT COUNT(*) n FROM ${table}`).first<{ n: number }>())!.n;

    it('prices every row in the base currency that is current after a queued revaluation', async () => {
      await rates().run();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      const [, result] = await Promise.all([
        ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' }),
        ledger.importTransactions({ rows: [row(0), row(1)], newPayees: [], newTags: [] }),
      ]);
      await finishChange('alice');
      expect(result).toMatchObject({ ok: true, imported: 2 });
      const refs = await db.prepare('SELECT ref_amount r FROM transactions').all<{ r: string }>();
      expect(refs.results.map((r) => r.r)).toEqual(['36', '36']);
    });

    it('refuses the whole file and writes nothing when the new base currency has no rate', async () => {
      await seedAccount('a', 'alice', '100');
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'PLN')").run();
      const result = await env.LEDGER.getByName('alice').importTransactions({
        rows: [row(0), row(1)],
        newPayees: ['Cafe'],
        newTags: [],
      });
      expect(result).toMatchObject({ ok: false, error: 'invalid_csv', problems: [{ row: 2 }, { row: 3 }] });
      expect(await count('transactions')).toBe(0);
      expect(await count('import_batches')).toBe(0);
      expect(await count('payees')).toBe(0);
      expect(await balance('a')).toBe('100');
    });

    it("refuses another user's category, payee and tag and writes nothing", async () => {
      await seedAccount('a', 'alice');
      await db.batch([
        db.prepare("INSERT INTO payees (id, user_id, name) VALUES ('p-b', 'bob', 'Theirs')"),
        db.prepare("INSERT INTO tags (id, user_id, name) VALUES ('t-b', 'bob', 'theirs')"),
        db.prepare(
          "INSERT INTO categories (id, user_id, name, type, color) VALUES ('c-b', 'bob', 'Theirs', 'expense', '#000000')",
        ),
      ]);
      const ledger = env.LEDGER.getByName('alice');
      const attempts = await Promise.allSettled([
        ledger.importTransactions({ rows: [row(0), row(1, { categoryId: 'c-b' })], newPayees: [], newTags: [] }),
        ledger.importTransactions({ rows: [row(0, { payeeId: 'p-b' })], newPayees: [], newTags: [] }),
        ledger.importTransactions({ rows: [row(0, { tagIds: ['t-b'] })], newPayees: [], newTags: [] }),
      ]);
      for (const attempt of attempts)
        expect(attempt).toMatchObject({ status: 'rejected', reason: { name: 'NotFoundError' } });
      expect(await count('transactions')).toBe(0);
      expect(await balance('a')).toBe('0');
    });

    it('checks any number of tag ids with a constant count of bound parameters', async () => {
      const ids = Array.from({ length: 150 }, (_, i) => `t${i}`);
      await db.batch(
        ids.map((id) => db.prepare('INSERT INTO tags (id, user_id, name) VALUES (?, ?, ?)').bind(id, 'alice', id)),
      );
      const bound: number[] = [];
      const spy = new Proxy(db, {
        get(target, prop) {
          if (prop !== 'prepare') return Reflect.get(target, prop).bind?.(target) ?? Reflect.get(target, prop);
          return (query: string) => {
            const stmt = target.prepare(query);
            return new Proxy(stmt, {
              get(s, p) {
                if (p !== 'bind') return Reflect.get(s, p).bind(s);
                return (...args: unknown[]) => {
                  bound.push(args.length);
                  return s.bind(...args);
                };
              },
            });
          };
        },
      });
      const user = getDb(spy as D1Database);
      await expect(assertOwnTags(user, 'alice', ids)).resolves.toBeUndefined();
      expect(Math.max(...bound)).toBeLessThanOrEqual(3);
      await expect(assertOwnTags(user, 'alice', [...ids, 'missing'])).rejects.toMatchObject({ name: 'NotFoundError' });
      await expect(assertOwnTags(user, 'bob', ids)).rejects.toMatchObject({ name: 'NotFoundError' });
    });

    it('counts one attempt per import and queues it behind other writes', async () => {
      await seedAccount('a', 'alice');
      const ledger = env.LEDGER.getByName('alice');
      const before = await ledger.stats();
      await Promise.all([
        ledger.createTransaction({ accountId: 'a', type: 'income', amount: '1', refAmount: '1', time: day }),
        ledger.importTransactions({ rows: [row(0), row(1)], newPayees: [], newTags: [] }),
        ledger.createTransaction({ accountId: 'a', type: 'income', amount: '1', refAmount: '1', time: day }),
      ]);
      const after = await ledger.stats();
      expect(after.writes - before.writes).toBe(3);
      expect(after.attempts - before.attempts).toBe(3);
      expect(await balance('a')).toBe('-18');
    });
  });

  describe('restoring a backup', () => {
    const backup = () =>
      parseBackup({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        data: {
          currencies: [],
          accounts: [
            {
              id: 'restored',
              userId: 'old',
              name: 'Restored',
              currencyCode: 'USD',
              initialBalance: '5',
              refInitialBalance: '5',
              currentBalance: '5',
              refCurrentBalance: '5',
            },
          ],
        },
      });
    const names = async () =>
      (await db.prepare('SELECT name FROM accounts ORDER BY name').all<{ name: string }>()).results.map((a) => a.name);
    const newAccount = {
      name: 'Fresh',
      currencyCode: 'USD',
      category: 'general' as const,
      initialBalance: '0',
      creditLimit: '0',
      excludeFromStats: false,
    };

    it('drops group items whose transaction or group is not in the backup', () => {
      const parsed = parseBackup({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        data: {
          transactions: [{ id: 't1' }],
          transactionGroups: [{ id: 'g1', name: 'Trip' }],
          transactionGroupItems: [
            { transactionId: 't1', groupId: 'g1' },
            { transactionId: 'gone', groupId: 'g1' },
            { transactionId: 't1', groupId: 'missing' },
          ],
        },
      });
      const items = parsed.tables.find((t) => t.key === 'transactionGroupItems')!.rows;
      expect(items).toEqual([{ transactionId: 't1', groupId: 'g1' }]);
    });

    it('applies in full or gives way to a queued account, never both', async () => {
      const ledger = env.LEDGER.getByName('alice');
      const [, restored] = await Promise.all([ledger.createAccount(newAccount), ledger.restoreBackup(backup())]);
      expect(restored).toEqual({ ok: false, error: 'account_not_empty' });
      expect(await names()).toEqual(['Fresh']);

      const first = await Promise.all([ledger.restoreBackup(backup()), ledger.createAccount(newAccount)]);
      expect(first[0]).toEqual({ ok: false, error: 'account_not_empty' });
    });

    it('restores first and then gives way to the account queued behind it', async () => {
      const ledger = env.LEDGER.getByName('alice');
      const [restored, created] = await Promise.all([ledger.restoreBackup(backup()), ledger.createAccount(newAccount)]);
      expect(restored).toEqual({ ok: true });
      expect(created).toEqual(expect.any(String));
      expect(await names()).toEqual(['Fresh', 'Restored']);
    });

    it('restores into an empty user, owns the rows and refuses a second restore', async () => {
      const ledger = env.LEDGER.getByName('alice');
      expect(await ledger.restoreBackup(backup())).toEqual({ ok: true });
      const row = await db.prepare('SELECT user_id u, name FROM accounts').first();
      expect(row).toEqual({ u: 'alice', name: 'Restored' });
      expect(await ledger.restoreBackup(backup())).toEqual({ ok: false, error: 'account_not_empty' });
    });

    describe('preferences', () => {
      const withPreferences = (preferences?: unknown) =>
        parseBackup({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          data: { settings: preferences === undefined ? { userId: 'old' } : { userId: 'old', preferences } },
        });
      const restoredPreferences = async (preferences?: unknown) => {
        expect(await env.LEDGER.getByName('alice').restoreBackup(withPreferences(preferences))).toEqual({ ok: true });
        return (
          await db.prepare("SELECT preferences p FROM user_settings WHERE user_id = 'alice'").first<{ p: string }>()
        )?.p;
      };

      it('keeps a valid watchedCategoryIds in order', async () => {
        expect(JSON.parse((await restoredPreferences({ watchedCategoryIds: ['b', 'a'] }))!)).toEqual({
          watchedCategoryIds: ['b', 'a'],
        });
      });

      it('keeps a valid dashboardLayout', async () => {
        const dashboardLayout = { order: ['b', 'a'], hidden: ['a'] };
        expect(JSON.parse((await restoredPreferences({ dashboardLayout }))!)).toEqual({ dashboardLayout });
      });

      it('drops only an invalid dashboardLayout and still restores', async () => {
        const stored = await restoredPreferences({
          watchedCategoryIds: ['a'],
          dashboardLayout: { order: ['Net Worth'], hidden: [] },
        });
        expect(JSON.parse(stored!)).toEqual({ watchedCategoryIds: ['a'] });
      });

      it('drops an invalid key and keeps the valid one, or an unknown key', async () => {
        expect(JSON.parse((await restoredPreferences({ watchedCategoryIds: [], unknown: 1 }))!)).toEqual({});
      });

      it.each([
        ['a string', 'text'],
        ['an array', ['a']],
        ['null', null],
        ['an object over 16 KB', { watchedCategoryIds: ['a'], padding: 'x'.repeat(16 * 1024) }],
      ])('stores {} for %s without rejecting the backup', async (_name, value) => {
        expect(await restoredPreferences(value)).toBe('{}');
      });

      it('restores a backup without the key to the column default', async () => {
        expect(await restoredPreferences()).toBe('{}');
      });
    });

    it('maps a failure inside the batch to a result and leaves nothing behind', async () => {
      await db
        .prepare("INSERT INTO accounts (id, user_id, name, currency_code) VALUES ('restored', 'bob', 'x', 'USD')")
        .run();
      const ledger = env.LEDGER.getByName('alice');
      expect(await ledger.restoreBackup(backup())).toEqual({ ok: false, error: 'restore_conflict' });
      expect(await names()).toEqual(['x']);
    });
  });
  describe('changing the base currency', () => {
    it('continues a running change before the first call that arrives after a reset', async () => {
      await seedAccount('a', 'alice', '100');
      await seedAccount('b', 'alice', '100');
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'PLN')").run();
      const record: ChangeRecord = {
        baseCurrencyCode: 'PLN',
        startedAt: '2026-01-10T12:00:00.000Z',
        state: 'running',
        accountIds: ['a', 'b'],
        accountsDone: 0,
        skipped: 0,
        attempts: 0,
      };
      await runInDurableObject(env.LEDGER.getByName('alice'), async (_instance, state) => {
        await state.storage.put(CHANGE_KEY, record);
        // A new object over the same storage, as after a reset. The runtime holds calls until the constructor's
        // `blockConcurrencyWhile` ends; waiting for a block queued behind it does the same here.
        const reset = new LedgerDO(state, env);
        await state.blockConcurrencyWhile(async () => {});
        await reset.createTransaction({ accountId: 'b', type: 'income', amount: '1', refAmount: '1', time: day });
        expect((await state.storage.get<ChangeRecord>(CHANGE_KEY))?.accountsDone).toBe(1);
      });
    });

    const setting = () =>
      db.prepare("SELECT base_currency_code c FROM user_settings WHERE user_id = 'alice'").first<{ c: string }>();
    const refOf = async (id: string) =>
      (await db.prepare('SELECT ref_amount r FROM transactions WHERE id = ?').bind(id).first<{ r: string }>())!.r;
    const rates = () =>
      db
        .prepare(
          `INSERT INTO exchange_rates (base_code, quote_code, date, rate)
         VALUES ('EUR', 'USD', '2026-01-10', '1.25'), ('EUR', 'PLN', '2026-01-10', '4.5')`,
        )
        .run();
    const seedBudget = () =>
      db.batch([
        db.prepare("INSERT INTO budget_lines (id, user_id, name, carry) VALUES ('l1', 'alice', 'Food', 'none')"),
        db.prepare("INSERT INTO budget_lines (id, user_id, name, carry) VALUES ('l2', 'bob', 'Theirs', 'none')"),
        db.prepare(
          "INSERT INTO budget_assignments (line_id, month, amount) VALUES ('l1', '2026-01', '50'), ('l1', '2026-02', '60'), ('l2', '2026-01', '5')",
        ),
      ]);
    const assignments = async (userId: string) =>
      (await db
        .prepare(
          'SELECT COUNT(*) n FROM budget_assignments a JOIN budget_lines l ON l.id = a.line_id WHERE l.user_id = ?',
        )
        .bind(userId)
        .first<{ n: number }>())!.n;

    beforeEach(async () => {
      await db.batch([
        db.prepare('DELETE FROM budget_assignments'),
        db.prepare('DELETE FROM budget_lines'),
        db.prepare('DROP TRIGGER IF EXISTS fail_revalue'),
      ]);
    });

    it('saves the currency at once and reports a running change, then revalues every account', async () => {
      await rates();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      const result = await ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' });
      expect(result).toMatchObject({
        ok: true,
        status: { state: 'running', baseCurrencyCode: 'PLN', accountsDone: 0, accountsTotal: 1, skipped: 0 },
      });
      expect(await setting()).toEqual({ c: 'PLN' });

      await finishChange('alice');
      expect(await ledger.baseCurrencyChange()).toMatchObject({ state: 'done', accountsDone: 1, skipped: 0 });
      const account = await db
        .prepare("SELECT ref_current_balance r FROM accounts WHERE id = 'a'")
        .first<{ r: string }>();
      expect(account!.r).toBe('360');
    });

    it('prices a write sent during the change in the new base currency', async () => {
      await rates();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      await ledger.changeBaseCurrency({ baseCurrencyCode: 'USD' });
      await finishChange('alice');
      const [, id] = await Promise.all([
        ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' }),
        ledger.createTransaction({ accountId: 'a', type: 'expense', amount: '10', time: day }),
      ]);
      expect(await refOf(id)).toBe('36');
    });

    it('counts a value without a rate as skipped and keeps its old value', async () => {
      await db.prepare("INSERT INTO currencies (code, name, decimals) VALUES ('JPY', 'Yen', 0)").run();
      await seedAccount('a', 'alice', '100');
      const ledger = env.LEDGER.getByName('alice');
      await ledger.changeBaseCurrency({ baseCurrencyCode: 'JPY' });
      await finishChange('alice');
      const status = await ledger.baseCurrencyChange();
      expect(status).toMatchObject({ state: 'done', baseCurrencyCode: 'JPY' });
      expect(status!.skipped).toBeGreaterThan(0);
    });

    it('refuses a different currency while a budget amount exists, and saves nothing', async () => {
      await seedAccount('a', 'alice', '0');
      await seedBudget();
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'USD')").run();
      const result = await env.LEDGER.getByName('alice').changeBaseCurrency({ baseCurrencyCode: 'PLN' });
      expect(result).toEqual({ ok: false, error: 'base_currency_locked_by_budget', count: 2 });
      expect(await setting()).toEqual({ c: 'USD' });
      expect(await assignments('alice')).toBe(2);
    });

    it('never refuses the stored currency, so a retry works while budgets exist', async () => {
      await seedAccount('a', 'alice', '0');
      await seedBudget();
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'USD')").run();
      const result = await env.LEDGER.getByName('alice').changeBaseCurrency({ baseCurrencyCode: 'USD' });
      expect(result).toMatchObject({ ok: true, status: { state: 'running', baseCurrencyCode: 'USD' } });
      expect(await assignments('alice')).toBe(2);
    });

    it('clears the own budget amounts when asked and keeps lines and categories', async () => {
      await seedAccount('a', 'alice', '0');
      await seedBudget();
      await db.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES ('alice', 'USD')").run();
      const result = await env.LEDGER.getByName('alice').changeBaseCurrency({
        baseCurrencyCode: 'PLN',
        clearBudgetAmounts: true,
      });
      expect(result).toMatchObject({ ok: true, status: { baseCurrencyCode: 'PLN' } });
      expect(await assignments('alice')).toBe(0);
      expect(await assignments('bob')).toBe(1);
      const lines = await db
        .prepare("SELECT COUNT(*) n FROM budget_lines WHERE user_id = 'alice'")
        .first<{ n: number }>();
      expect(lines!.n).toBe(1);
    });
  });
});
