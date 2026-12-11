/** Test-only: lives under `test/`, which the Worker's entry never imports, so no deployment contains it. */
import Big from 'big.js';
import { env } from 'cloudflare:workers';

import { MAX_IMPORT_ROWS } from '@mt/ledger';

import type { Client } from '../helpers';

export interface LedgerShape {
  transactions: number;
  /** The history ends now and goes this far back. */
  years: number;
  accounts: number;
  categories: number;
  payees: number;
  tags: number;
  /** One transaction in this many is split between two categories. */
  splitEvery: number;
}

export const LARGE_LEDGER: LedgerShape = {
  transactions: 50_000,
  years: 5,
  accounts: 8,
  categories: 40,
  payees: 200,
  tags: 20,
  splitEvery: 25,
};

const DAY_MS = 86_400_000;

async function created(client: Client, path: string, body: unknown): Promise<string> {
  const res = await client.json<{ id: string }>(path, { body });
  if (res.status !== 201) throw new Error(`${path} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id;
}

/**
 * Fills the user's empty ledger through `LedgerDO`: the rows go in through the bulk path that CSV import uses, with
 * their payees and tags, and the splits, which that path does not carry, through `setSplits`. The same shape always
 * gives the same amounts and labels; only the dates move with today. The user has no base currency, so no exchange
 * rates are needed.
 */
export async function seedLargeLedger(client: Client, shape: LedgerShape): Promise<void> {
  const accountIds: string[] = [];
  for (let i = 0; i < shape.accounts; i++) {
    accountIds.push(await created(client, '/api/accounts', { name: `Account ${i + 1}`, currencyCode: 'USD' }));
  }
  const categoryIds: string[] = [];
  for (let i = 0; i < shape.categories; i++) {
    categoryIds.push(await created(client, '/api/categories', { name: `Category ${i + 1}`, color: '#888888' }));
  }
  const payees = Array.from({ length: shape.payees }, (_, i) => `Payee ${i + 1}`);
  const tags = Array.from({ length: shape.tags }, (_, i) => `Tag ${i + 1}`);

  const ledger = env.LEDGER.getByName(client.userId);
  const now = Date.now();
  const step = (shape.years * 365.25 * DAY_MS) / shape.transactions;
  for (let first = 0; first < shape.transactions; first += MAX_IMPORT_ROWS) {
    const rows = Array.from({ length: Math.min(MAX_IMPORT_ROWS, shape.transactions - first) }, (_, offset) => {
      const i = first + offset;
      return {
        row: i + 1,
        accountId: accountIds[i % accountIds.length]!,
        // One row in ten is income.
        type: i % 10 === 9 ? ('income' as const) : ('expense' as const),
        amount: `${(i % 97) + 1}.${String(i % 100).padStart(2, '0')}`,
        time: new Date(now - Math.round(i * step)),
        // Not in step with the accounts, so every account uses every category.
        categoryId: categoryIds[(i + Math.floor(i / accountIds.length)) % categoryIds.length]!,
        payeeId: null,
        newPayee: payees[i % payees.length]!,
        tagIds: [],
        // Every third row is tagged.
        newTags: i % 3 === 0 ? [tags[(i / 3) % tags.length]!] : [],
        note: null,
      };
    });
    const result = await ledger.importTransactions({ rows, newPayees: payees, newTags: tags });
    if (!result.ok) throw new Error(`import failed: ${JSON.stringify(result)}`);
  }

  const { results } = await env.DB.prepare(
    `SELECT id, amount, category_id AS categoryId FROM transactions WHERE user_id = ? ORDER BY time DESC`,
  )
    .bind(client.userId)
    .all<{ id: string; amount: string; categoryId: string }>();
  for (let i = 0; i < results.length; i += shape.splitEvery) {
    const { id, amount, categoryId } = results[i]!;
    const other = categoryIds[(categoryIds.indexOf(categoryId) + 1) % categoryIds.length]!;
    const split = await ledger.setSplits(id, [
      { categoryId, amount: new Big(amount).minus('0.50').toFixed() },
      { categoryId: other, amount: '0.50' },
    ]);
    if (!split.ok) throw new Error(`split failed: ${split.error}`);
  }
}
