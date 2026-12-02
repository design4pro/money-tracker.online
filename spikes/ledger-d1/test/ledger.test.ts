import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  checkInvariant,
  createTransaction,
  createTransfer,
  restoreTransaction,
  stats,
  trashTransaction,
} from '../src/ledger';

const db = env.DB;

async function seedAccount(id: string, initial = '100') {
  await db
    .prepare('INSERT INTO accounts (id, user_id, initial_balance, current_balance) VALUES (?, ?, ?, ?)')
    .bind(id, 'u1', initial, initial)
    .run();
}
const balance = async (id: string) =>
  (await db.prepare('SELECT current_balance b FROM accounts WHERE id=?').bind(id).first<{ b: string }>())!.b;

beforeEach(async () => {
  await db.batch([db.prepare('DELETE FROM transactions'), db.prepare('DELETE FROM accounts')]);
});

describe('ledger on D1', () => {
  it('create moves the balance, planned rows do not', async () => {
    await seedAccount('a');
    await createTransaction(db, { id: 't1', accountId: 'a', amount: '-30.5' });
    await createTransaction(db, { id: 't2', accountId: 'a', amount: '-1000', isPlanned: true });
    expect(await balance('a')).toBe('69.5');
    expect((await checkInvariant(db, 'a')).ok).toBe(true);
  });

  it('keeps 18-digit decimals exact (beyond float and 64-bit integer range)', async () => {
    await seedAccount('a', '0.000000000000000001');
    await createTransaction(db, { id: 't1', accountId: 'a', amount: '123456789012345678.000000000000000002' });
    expect(await balance('a')).toBe('123456789012345678.000000000000000003');
    expect((await checkInvariant(db, 'a')).ok).toBe(true);
  });

  it('trash and restore round-trip', async () => {
    await seedAccount('a');
    await createTransaction(db, { id: 't1', accountId: 'a', amount: '-40' });
    await trashTransaction(db, 't1');
    expect(await balance('a')).toBe('100');
    await trashTransaction(db, 't1'); // idempotent
    expect(await balance('a')).toBe('100');
    await restoreTransaction(db, 't1');
    expect(await balance('a')).toBe('60');
    expect((await checkInvariant(db, 'a')).ok).toBe(true);
  });

  it('50 concurrent writes on one account lose nothing', async () => {
    await seedAccount('a', '0');
    await Promise.all(
      Array.from({ length: 50 }, (_, i) => createTransaction(db, { id: `t${i}`, accountId: 'a', amount: '1.1' })),
    );
    expect(await balance('a')).toBe('55');
    console.log(`contention: ${stats.attempts} CAS attempts for ${stats.writes} writes`);
    const rows = await db.prepare('SELECT COUNT(*) c FROM transactions').first<{ c: number }>();
    expect(rows!.c).toBe(50);
    expect((await checkInvariant(db, 'a')).ok).toBe(true);
    // All 50 writers retry against each other, so the run takes seconds and CI runners are slower than 5 s.
  }, 30_000);

  it('transfer is atomic and conserves money under concurrency', async () => {
    await seedAccount('a', '1000');
    await seedAccount('b', '0');
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        createTransfer(db, { fromTxId: `f${i}`, toTxId: `g${i}`, fromAccountId: 'a', toAccountId: 'b', amount: '10' }),
      ),
    );
    expect(await balance('a')).toBe('800');
    expect(await balance('b')).toBe('200');
    expect((await checkInvariant(db, 'a')).ok).toBe(true);
    expect((await checkInvariant(db, 'b')).ok).toBe(true);
  });

  it('a lost race writes nothing (guarded follow-up)', async () => {
    await seedAccount('a');
    // Stale version: CAS matches no row, so the guarded INSERT must be a no-op
    const res = await db.batch([
      db
        .prepare('UPDATE accounts SET current_balance = ?, version = version + 1 WHERE id = ? AND version = ?')
        .bind('0', 'a', 99),
      db.prepare("INSERT INTO transactions (id, account_id, amount) SELECT 'x', 'a', '1' WHERE changes() = 1"),
    ]);
    expect(res[0]!.meta.changes).toBe(0);
    const c = await db.prepare('SELECT COUNT(*) c FROM transactions').first<{ c: number }>();
    expect(c!.c).toBe(0);
  });
});
