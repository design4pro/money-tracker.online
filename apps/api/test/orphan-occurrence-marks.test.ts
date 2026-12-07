import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { resetDatabase, signUp, type Client } from './helpers';

const MIGRATION = 'clear_orphan_occurrence_marks';

interface Row {
  id: string;
  recurring_id: string | null;
  occurrence_date: string | null;
  deleted_at: number | null;
  [column: string]: unknown;
}

const rows = async (table: string) =>
  (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all<Row>()).results;

/** The tables the migration must leave alone, as they are now. */
const untouched = () => Promise.all(['accounts', 'balances', 'recurring_payments'].map(rows));

/** Runs the migration's own SQL again, over the rows the test has made; the setup file ran it on an empty database. */
async function runMigration() {
  const migration = env.TEST_MIGRATIONS.find((m) => m.name.includes(MIGRATION));
  if (!migration) throw new Error(`no migration named ${MIGRATION}`);
  await env.DB.batch(migration.queries.map((query) => env.DB.prepare(query)));
}

/** A monthly expense rule with its first two occurrences recorded, the second one's transaction then trashed. */
async function ruleWithPayments(client: Client, accountId: string, name: string) {
  const created = await client.json<{ id: string }>('/api/recurring', {
    body: { name, accountId, type: 'expense', amount: '10', unit: 'month', startDate: '2026-01-15' },
  });
  expect(created.status).toBe(201);
  for (let occurrence = 0; occurrence < 2; occurrence++) {
    const recorded = await client.json(`/api/recurring/${created.body.id}/record`, { method: 'POST' });
    expect(recorded.status).toBe(200);
  }
  const second = await env.DB.prepare('SELECT id FROM transactions WHERE recurring_id = ? AND occurrence_date = ?')
    .bind(created.body.id, '2026-02-15')
    .first<{ id: string }>();
  expect((await client.request(`/api/transactions/${second!.id}/trash`, { method: 'POST' })).ok).toBe(true);
  return created.body.id;
}

describe('migration: clear orphan occurrence marks', () => {
  it('clears both marks where no recurring payment has the id and changes nothing else', async () => {
    await resetDatabase();
    const client = await signUp('orphans@example.com');
    const account = await client.json<{ id: string }>('/api/accounts', {
      body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100' },
    });
    const live = await ruleWithPayments(client, account.body.id, 'Rent');
    const gone = await ruleWithPayments(client, account.body.id, 'Gym');
    const ordinary = await client.json('/api/transactions', {
      body: {
        accountId: account.body.id,
        type: 'expense',
        amount: '5',
        refAmount: '5',
        time: '2026-01-10T12:00:00.000Z',
      },
    });
    expect(ordinary.status).toBe(201);
    // Removing only the rule's row leaves its transactions marked with an id that matches nothing.
    await env.DB.prepare('DELETE FROM recurring_payments WHERE id = ?').bind(gone).run();

    const before = await rows('transactions');
    const others = await untouched();
    const orphans = before.filter((row) => row.recurring_id === gone);
    const kept = before.filter((row) => row.recurring_id === live);
    expect(orphans.map((row) => row.deleted_at === null)).toEqual([true, false]);
    expect(kept.map((row) => row.deleted_at === null)).toEqual([true, false]);
    expect(before).toHaveLength(5);

    await runMigration();

    expect(await rows('transactions')).toEqual(
      before.map((row) => (row.recurring_id === gone ? { ...row, recurring_id: null, occurrence_date: null } : row)),
    );
    expect(await untouched()).toEqual(others);
  });
});
