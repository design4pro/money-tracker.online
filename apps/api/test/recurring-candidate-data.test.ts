import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import type { RecurringCandidateDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeSampleRates } from '../src/lib/sample-rates';
import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Four payments 30 days apart on a new account, which makes each note a candidate. */
async function addHistory(client: Client, notes: string[]) {
  const account = await client.json('/api/accounts', { body: { name: 'Wallet', currencyCode: 'USD' } });
  expect(account.status).toBe(201);
  for (const note of notes) {
    for (const days of [100, 70, 40, 10]) {
      const res = await client.json('/api/transactions', {
        body: { accountId: account.body.id, type: 'expense', amount: '15.99', note, time: daysAgo(days) },
      });
      expect(res.status).toBe(201);
    }
  }
  return account.body.id as string;
}

async function candidates(client: Client): Promise<RecurringCandidateDto[]> {
  const res = await client.json<RecurringCandidateDto[]>('/api/recurring/candidates');
  expect(res.status).toBe(200);
  return res.body;
}

async function exportBackup(client: Client) {
  const res = await client.request('/api/export/backup.json');
  expect(res.status).toBe(200);
  return res.json<{ data: Record<string, any> }>();
}

/** Deletes alice's account, signs her up again and restores `backup` into the new account. */
async function restoreAfresh(backup: unknown): Promise<Client> {
  await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
  const again = await signUp('alice@example.com');
  expect(await again.json('/api/import/backup', { body: backup })).toMatchObject({ status: 201 });
  return again;
}

async function dismiss(client: Client, signature: string) {
  const res = await client.json('/api/recurring/candidates/dismiss', { body: { signature } });
  expect(res.status).toBe(204);
}

/** The user's stored answers, read from D1: no route lists them, and a deleted user has no session to ask with. */
async function resolutions(userId: string) {
  const { results } = await env.DB.prepare(
    'SELECT signature, resolution FROM recurring_candidate_resolutions WHERE user_id = ? ORDER BY signature',
  )
    .bind(userId)
    .all<{ signature: string; resolution: string }>();
  return results;
}

describe('candidate resolutions as user data', () => {
  it("goes with the deleted account, and leaves another user's", async () => {
    await dismiss(alice, 'netflix|a|USD|expense');
    await dismiss(bob, 'netflix|a|USD|expense');

    const res = await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(res.status).toBe(204);

    expect(await resolutions(alice.userId)).toEqual([]);
    expect(await resolutions(bob.userId)).toEqual([{ signature: 'netflix|a|USD|expense', resolution: 'dismissed' }]);
  });

  it('is in the backup, and after a restore an answered candidate stays hidden', async () => {
    const accountId = await addHistory(alice, ['Netflix', 'Gym', 'Spotify']);
    const [netflix, gym] = ['netflix', 'gym'].map((note) => `${note}|${accountId}|USD|expense`);
    await dismiss(alice, netflix!);
    // Accepted, and the rule deleted since: only the stored answer still hides the candidate.
    const rule = await alice.json('/api/recurring', {
      body: {
        name: 'Gym',
        accountId,
        type: 'expense',
        amount: '15.99',
        unit: 'month',
        startDate: daysAgo(0).slice(0, 10),
        candidateSignature: gym,
      },
    });
    expect(rule.status).toBe(201);
    expect((await alice.request(`/api/recurring/${rule.body.id}`, { method: 'DELETE' })).status).toBe(204);
    await dismiss(bob, 'bobs|b|USD|expense');

    const backup = await exportBackup(alice);
    expect(backup.data.recurringCandidateResolutions.map((r: any) => [r.signature, r.resolution]).sort()).toEqual([
      [gym, 'accepted'],
      [netflix, 'dismissed'],
    ]);

    const again = await restoreAfresh(backup);

    expect(await resolutions(again.userId)).toEqual([
      { signature: gym, resolution: 'accepted' },
      { signature: netflix, resolution: 'dismissed' },
    ]);
    expect((await candidates(again)).map((c) => c.name)).toEqual(['Spotify']);
    expect((await exportBackup(again)).data.recurringCandidateResolutions.map((r: any) => r.resolvedAt).sort()).toEqual(
      backup.data.recurringCandidateResolutions.map((r: any) => r.resolvedAt).sort(),
    );
  }, 20_000);

  it('is none after restoring a backup made before resolutions were stored', async () => {
    await addHistory(alice, ['Netflix']);
    const backup = await exportBackup(alice);
    delete backup.data.recurringCandidateResolutions;

    const again = await restoreAfresh(backup);

    expect(await resolutions(again.userId)).toEqual([]);
    expect((await candidates(again)).map((c) => c.name)).toEqual(['Netflix']);
  }, 20_000);

  it("is cleared when the sample ledger replaces what the user had, and another user's stays", async () => {
    const today = daysAgo(0).slice(0, 10);
    await storeSampleRates(getDb(env.DB), today);
    // An empty ledger can still hold answers: dismissing needs no account.
    await dismiss(alice, 'netflix|a|USD|expense');
    await dismiss(bob, 'netflix|a|USD|expense');

    expect(await env.LEDGER.getByName(alice.userId).seedSampleData({ today, seed: 1 })).toEqual({ ok: true });

    expect(await resolutions(alice.userId)).toEqual([]);
    expect(await resolutions(bob.userId)).toHaveLength(1);
  }, 20_000);
});
