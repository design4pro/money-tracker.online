import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { countingD1, resetDatabase, signUp } from './helpers';
import { ENDPOINTS } from './measure/endpoints';
import { seedLargeLedger } from './measure/large-ledger';
import { measureEndpoints } from './measure/measure';

beforeEach(resetDatabase);

describe('a metered D1 binding', () => {
  it('sums the rows every query reads, whichever way its result is asked for', async () => {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS metered (a INTEGER, b INTEGER)').run();
    await env.DB.prepare('DELETE FROM metered').run();
    await env.DB.prepare('INSERT INTO metered VALUES (1, 2), (3, 4), (5, 6)').run();
    const { d1, counter } = countingD1(env.DB, { meterRows: true });
    const select = () => d1.prepare('SELECT a, b FROM metered WHERE a > ?').bind(0);

    expect((await select().all()).results).toHaveLength(3);
    expect(await select().raw()).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
    expect(await select().first()).toEqual({ a: 1, b: 2 });
    await d1.batch([select(), select()]);

    expect(counter.queries).toBe(5);
    expect(counter.rowsRead).toBe(15);
  });

  it('refuses to meter a write that returns rows, which it would have to run twice', async () => {
    const { d1 } = countingD1(env.DB, { meterRows: true });

    await expect(async () => d1.prepare('DELETE FROM tags RETURNING id').raw()).rejects.toThrow('cannot meter');
  });
});

const SMALL = { transactions: 600, years: 5, accounts: 3, categories: 5, payees: 4, tags: 3, splitEvery: 20 };

describe('the large-ledger seed', () => {
  it('builds a ledger of the asked shape for one user', async () => {
    const client = await signUp('large@example.com');

    await seedLargeLedger(client, SMALL);

    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS transactions, COUNT(DISTINCT account_id) AS accounts,
              COUNT(DISTINCT category_id) AS categories, COUNT(DISTINCT payee_id) AS payees,
              (MAX(time) - MIN(time)) / 86400000.0 AS days,
              (SELECT COUNT(DISTINCT tag_id) FROM transaction_tags) AS tags,
              (SELECT COUNT(DISTINCT transaction_id) FROM transaction_splits) AS split,
              (SELECT COUNT(*) FROM import_batches) AS imports
       FROM transactions WHERE user_id = ?`,
    )
      .bind(client.userId)
      .first<Record<string, number>>();
    expect(row).toMatchObject({ transactions: 600, accounts: 3, categories: 5, payees: 4, tags: 3, split: 30 });
    // 600 rows through the bulk path, which takes at most 500 at a time.
    expect(row!.imports).toBe(2);
    expect(row!.days).toBeGreaterThan(5 * 365 - 5);
    expect(row!.days).toBeLessThan(5 * 366);
  });
});

describe('the analytics measurement', () => {
  it('records rows read, queries and wall time per endpoint for the last 12 months and all time', async () => {
    const client = await signUp('large@example.com');
    await seedLargeLedger(client, SMALL);

    const figures = await measureEndpoints(client, ENDPOINTS, { years: SMALL.years, runs: 1 });

    const names = [
      'overview',
      'spending-by-category (month)',
      'spending-by-category (range)',
      'cash flow (by month)',
      'money flow',
      'net worth history (by month)',
      'pivot (tags by month)',
    ];
    expect(figures.map(({ endpoint, range }) => [endpoint, range])).toEqual(
      names.flatMap((name) => [
        [name, '12 months'],
        [name, 'all time'],
      ]),
    );
    // A longer range costs more rows, never more queries.
    for (const name of names) {
      const [short, long] = figures.filter((figure) => figure.endpoint === name);
      expect(long!.queries, name).toBe(short!.queries);
    }
    const [year, all] = figures;
    // The overview takes at most 24 months, so that is what "all time" can ask it for.
    expect(year!.path).toMatch(/months=12$/);
    expect(all!.path).toMatch(/months=24$/);
    // 120 rows a year: the longer range reads more of them with the same queries.
    expect(year!.rowsRead).toBeGreaterThan(120);
    expect(all!.rowsRead).toBeGreaterThan(year!.rowsRead + 100);
    for (const figure of figures) expect(figure.wallMs).toBeGreaterThan(0);
  });

  it('fails on an endpoint that does not answer 200, rather than timing the error', async () => {
    const client = await signUp('large@example.com');

    const broken = [{ name: 'nothing', path: () => '/analytics/nothing' }];

    await expect(measureEndpoints(client, broken, { years: 5, runs: 1 })).rejects.toThrow('404');
  });
});
