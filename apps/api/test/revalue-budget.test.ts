import Big from 'big.js';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { getDb } from '../src/lib/db';
import { findRate, rateTable, storeRates } from '../src/lib/rates';
import { revalueAccount } from '../src/lib/revalue';

const raw = env.DB;
const USER = 'alice';
const START = Date.UTC(2025, 0, 1);
const DAY_MS = 86_400_000;
const isoDay = (offset: number) => new Date(START + offset * DAY_MS).toISOString().slice(0, 10);

/** A D1 binding that counts every call that reaches the database: `all`, `first`, `run`, `raw`, `exec` and `batch`. */
function countingD1(real: D1Database) {
  const counter = { calls: 0 };
  const originals = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy: D1PreparedStatement = new Proxy(statement, {
      get(target, prop) {
        if (prop === 'all' || prop === 'first' || prop === 'run' || prop === 'raw') {
          return (...args: unknown[]) => {
            counter.calls++;
            return (target as any)[prop](...args);
          };
        }
        if (prop === 'bind') return (...args: unknown[]) => wrap(target.bind(...args));
        const value = (target as any)[prop];
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    originals.set(proxy, statement);
    return proxy;
  };
  const d1 = new Proxy(real, {
    get(target, prop) {
      if (prop === 'prepare') return (sql: string) => wrap(target.prepare(sql));
      if (prop === 'batch') {
        return (statements: D1PreparedStatement[]) => {
          counter.calls++;
          return target.batch(statements.map((s) => originals.get(s) ?? s));
        };
      }
      if (prop === 'exec') {
        return (sql: string) => {
          counter.calls++;
          return target.exec(sql);
        };
      }
      const value = (target as any)[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { d1, counter };
}

async function reset() {
  await raw.batch(
    ['exchange_rates', 'balances', 'transactions', 'accounts', 'user_settings', 'currencies'].map((t) =>
      raw.prepare(`DELETE FROM ${t}`),
    ),
  );
  await raw
    .prepare(
      "INSERT INTO currencies (code, name) VALUES ('EUR', 'Euro'), ('PLN', 'Zloty'), ('USD', 'US Dollar'), ('GBP', 'Pound')",
    )
    .run();
}

/** Units of USD and GBP per 1 EUR on a day; the values are chosen so every division below is exact. */
const usdPerEur = (offset: number) => [2, 4, 5, 8][Math.floor(offset / 30) % 4]!;
const gbpPerEur = (offset: number) => [2, 4][Math.floor(offset / 45) % 2]!;
const PLN_PER_EUR = 4;

interface Seed {
  /** Expected base-currency value of each transaction that has a rate; the early one keeps its stale value. */
  expectedRef: Record<string, string>;
  /** Expected current base-currency balance by account id. */
  expectedBalance: Record<string, string>;
}

async function seed(days: number): Promise<Seed> {
  await reset();
  await raw.prepare("INSERT INTO user_settings (user_id, base_currency_code) VALUES (?, 'PLN')").bind(USER).run();
  const accounts = { pln: 'a-pln', usd: 'a-usd', gbp: 'a-gbp', usd2: 'a-usd2' };
  const currency = { pln: 'PLN', usd: 'USD', gbp: 'GBP', usd2: 'USD' };
  for (const [key, id] of Object.entries(accounts)) {
    await raw
      .prepare(
        `INSERT INTO accounts (id, user_id, name, currency_code, initial_balance, ref_initial_balance, created_at)
         VALUES (?, ?, ?, ?, '100', '100', ?)`,
      )
      .bind(id, USER, key, currency[key as keyof typeof currency], START)
      .run();
  }

  const rates: { baseCode: string; quoteCode: string; date: string; rate: string }[] = [];
  for (let d = 0; d < days; d++) {
    rates.push({ baseCode: 'EUR', quoteCode: 'PLN', date: isoDay(d), rate: String(PLN_PER_EUR) });
    rates.push({ baseCode: 'EUR', quoteCode: 'USD', date: isoDay(d), rate: String(usdPerEur(d)) });
    rates.push({ baseCode: 'EUR', quoteCode: 'GBP', date: isoDay(d), rate: String(gbpPerEur(d)) });
  }
  await storeRates(getDb(raw), 'test', rates);

  const rows: Record<string, unknown>[] = [];
  const expectedRef: Record<string, string> = {};
  const signed: Record<string, Big> = { pln: new Big(0), usd: new Big(0), gbp: new Big(0), usd2: new Big(0) };
  const refOf = (code: string, amount: string, d: number) => {
    if (code === 'PLN') return new Big(amount);
    const perEur = code === 'USD' ? usdPerEur(d) : gbpPerEur(d);
    return new Big(amount).times(PLN_PER_EUR).div(perEur).round(2);
  };
  const add = (
    id: string,
    key: keyof typeof accounts,
    type: 'income' | 'expense',
    amount: string,
    d: number,
    transferId: string | null = null,
    pricedAs: { code: string; amount: string } | null = null,
  ) => {
    const code = currency[key];
    const ref = pricedAs ? refOf(pricedAs.code, pricedAs.amount, d) : refOf(code, amount, d);
    rows.push({
      id,
      user_id: USER,
      account_id: accounts[key],
      currency_code: code,
      amount,
      ref_amount: '999',
      type,
      time: START + d * DAY_MS + 12 * 3_600_000,
      transfer_id: transferId,
    });
    expectedRef[id] = ref.toFixed();
    signed[key] = type === 'income' ? signed[key]!.plus(ref) : signed[key]!.minus(ref);
  };

  for (let d = 0; d < days; d++) {
    add(`pln-${d}`, 'pln', d % 2 ? 'income' : 'expense', String(10 + (d % 7)), d);
    add(`usd-${d}`, 'usd', 'expense', String(20 + (d % 5)), d);
    add(`usd2-${d}`, 'usd2', 'income', String(8 + (d % 3)), d);
    if (d % 7 === 0) {
      // A USD to GBP transfer: both legs are priced from the USD amount that left the source.
      add(`out-${d}`, 'usd', 'expense', '100', d, `t-${d}`);
      add(`in-${d}`, 'gbp', 'income', '80', d, `t-${d}`, { code: 'USD', amount: '100' });
    }
  }
  // Dated before the first stored quote: it has no rate, so it keeps its old value and counts as skipped.
  rows.push({
    id: 'early',
    user_id: USER,
    account_id: accounts.usd,
    currency_code: 'USD',
    amount: '5',
    ref_amount: '999',
    type: 'income',
    time: START - DAY_MS,
    transfer_id: null,
  });
  signed.usd = signed.usd!.plus(999);

  await raw
    .prepare(
      `INSERT INTO transactions (id, user_id, account_id, currency_code, amount, ref_amount, type, time, transfer_id)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.user_id'), json_extract(value, '$.account_id'),
              json_extract(value, '$.currency_code'), json_extract(value, '$.amount'),
              json_extract(value, '$.ref_amount'), json_extract(value, '$.type'), json_extract(value, '$.time'),
              json_extract(value, '$.transfer_id')
       FROM json_each(?)`,
    )
    .bind(JSON.stringify(rows))
    .run();

  const expectedBalance: Record<string, string> = {};
  for (const key of Object.keys(accounts) as (keyof typeof accounts)[]) {
    const initial = refOf(currency[key], '100', 0);
    expectedBalance[accounts[key]] = initial.plus(signed[key]!).toFixed();
  }
  return { expectedRef, expectedBalance };
}

async function run(days: number) {
  const s = await seed(days);
  const { d1, counter } = countingD1(raw);
  const db = getDb(d1);
  const result = { accounts: 0, skipped: 0 };
  for (const accountId of ['a-pln', 'a-usd', 'a-gbp', 'a-usd2']) {
    const outcome = await revalueAccount(db, d1, USER, accountId, 'PLN');
    if (outcome.status !== 'done') throw new Error(`account ${accountId} was dropped`);
    result.accounts++;
    result.skipped += outcome.skipped;
  }
  return { s, result, calls: counter.calls };
}

describe('revalueAccount query budget', () => {
  beforeEach(reset);

  it('makes the same number of D1 calls for 30 and 365 days, within a bound linear in accounts and pairs', async () => {
    const short = await run(30);
    const long = await run(365);
    expect(long.calls).toBe(short.calls);

    const accounts = 4;
    const pairs = 2;
    expect(long.calls).toBeLessThanOrEqual(14 * accounts + 2 * pairs + 5);
    console.log(`revalueAccount D1 calls: 30 days = ${short.calls}, 365 days = ${long.calls}`);
  });

  it('prices every transaction, balance and history like the per-day rate lookup', async () => {
    const { s, result } = await run(365);
    expect(result).toEqual({ accounts: 4, skipped: 1 });

    const { results: txs } = await raw
      .prepare('SELECT id, ref_amount FROM transactions')
      .all<{ id: string; ref_amount: string }>();
    expect(txs).toHaveLength(Object.keys(s.expectedRef).length + 1);
    for (const tx of txs) expect(tx.ref_amount).toBe(tx.id === 'early' ? '999' : s.expectedRef[tx.id]);

    const { results: accs } = await raw
      .prepare('SELECT id, ref_current_balance FROM accounts')
      .all<{ id: string; ref_current_balance: string }>();
    for (const acc of accs) expect(acc.ref_current_balance).toBe(s.expectedBalance[acc.id]);

    const usdInitial = await raw
      .prepare("SELECT ref_initial_balance r FROM accounts WHERE id = 'a-usd'")
      .first<{ r: string }>();
    expect(usdInitial!.r).toBe('200'); // 100 USD at 4 / 2 PLN on the first day

    const last = await raw
      .prepare("SELECT amount FROM balances WHERE account_id = 'a-usd' ORDER BY date DESC LIMIT 1")
      .first<{ amount: string }>();
    expect(last!.amount).toBe(s.expectedBalance['a-usd']);
  });
});

describe('rateTable', () => {
  beforeEach(async () => {
    await reset();
    await storeRates(getDb(raw), 'test', [
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-05', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-02-01', rate: '1.6' },
      { baseCode: 'EUR', quoteCode: 'PLN', date: '2026-01-10', rate: '4.5' },
      { baseCode: 'GBP', quoteCode: 'USD', date: '2026-01-07', rate: '1.3' },
      { baseCode: 'EUR', quoteCode: 'GBP', date: '2026-01-03', rate: '0.9' },
    ]);
  });

  it('agrees with findRate on direct, inverse, EUR-derived and missing pairs and on days before the first quote', async () => {
    const db = getDb(raw);
    const days = [
      '2025-12-31',
      '2026-01-03',
      '2026-01-05',
      '2026-01-07',
      '2026-01-10',
      '2026-01-31',
      '2026-02-01',
      '2026-03-01',
    ];
    // Into USD: EUR is inverse of the stored quote, GBP is direct and derived, PLN is derived; into PLN: USD and GBP
    // are derived through EUR and EUR is inverse.
    for (const quote of ['USD', 'PLN']) {
      const table = await rateTable(db, ['USD', 'GBP', 'EUR', 'PLN'], quote);
      for (const day of days) {
        for (const base of ['USD', 'GBP', 'EUR', 'PLN']) {
          expect(await table.find(base, quote, day)).toEqual(await findRate(db, base, quote, day));
        }
      }
    }
  });

  it('agrees with findRate with three foreign currencies sharing the EUR legs of the base', async () => {
    const db = getDb(raw);
    await raw.prepare("INSERT INTO currencies (code, name) VALUES ('CHF', 'Franc')").run();
    const eurPln = ['2026-01-02', '2026-01-09', '2026-01-16', '2026-01-23', '2026-01-30'];
    await storeRates(getDb(raw), 'test', [
      ...eurPln.map((date, i) => ({ baseCode: 'EUR', quoteCode: 'PLN', date, rate: String(4 + i / 4) })),
      ...eurPln.map((date, i) => ({ baseCode: 'EUR', quoteCode: 'CHF', date, rate: String(1 + i / 10) })),
      { baseCode: 'EUR', quoteCode: 'USD', date: '2026-01-05', rate: '1.25' },
      { baseCode: 'EUR', quoteCode: 'GBP', date: '2026-01-12', rate: '0.8' },
    ]);
    const table = await rateTable(db, ['USD', 'GBP', 'CHF', 'PLN'], 'PLN');
    for (let d = 1; d <= 31; d++) {
      const day = `2026-01-${String(d).padStart(2, '0')}`;
      for (const base of ['USD', 'GBP', 'CHF', 'EUR']) {
        expect(await table.find(base, 'PLN', day)).toEqual(await findRate(db, base, 'PLN', day));
      }
    }
  });
});
