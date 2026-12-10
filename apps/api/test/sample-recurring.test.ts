import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { RecurringCandidateDto } from '@mt/shared';

import { getDb } from '../src/lib/db';
import { storeSampleRates } from '../src/lib/sample-rates';
import { resetDatabase, signUp } from './helpers';

/** The routes read the real clock, so the sample ledger is seeded relative to it. */
const TODAY = new Date().toISOString().slice(0, 10);

beforeEach(resetDatabase);

async function sampleUser() {
  await storeSampleRates(getDb(env.DB), TODAY);
  const user = await signUp('alice@example.com');
  expect(await env.LEDGER.getByName(user.userId).seedSampleData({ today: TODAY, seed: 1 })).toEqual({ ok: true });
  return user;
}

interface RuleDto {
  name: string;
  kind: string;
  variableAmount: boolean;
  currencyCode: string;
  accountId: string;
  occurrenceTotal: number | null;
  refAmount: string | null;
}

describe('recurring payments of a fresh sample ledger', () => {
  it('suggests the internet bill that no recurring payment covers', async () => {
    const alice = await sampleUser();

    const { status, body } = await alice.json<RecurringCandidateDto[]>('/api/recurring/candidates');

    expect(status).toBe(200);
    expect(body.find((c) => c.name === 'FiberNet internet')).toMatchObject({
      type: 'expense',
      amount: '49',
      unit: 'month',
      interval: 1,
      confidence: 'high',
    });
  });

  it('lists a variable bill, an installment of 12 and a rule in euros, with balances intact', async () => {
    const alice = await sampleUser();

    const rules = (await alice.json<RuleDto[]>('/api/recurring')).body;
    const byName = Object.fromEntries(rules.map((r) => [r.name, r]));
    const accounts = (await alice.json<{ id: string; currencyCode: string }[]>('/api/accounts')).body;

    expect(byName.Electricity).toMatchObject({ kind: 'bill', variableAmount: true });
    expect(byName['New phone']).toMatchObject({ kind: 'installment', occurrenceTotal: 12 });
    expect(byName['Cloud storage']).toMatchObject({ currencyCode: 'EUR' });
    expect(byName['Cloud storage']!.refAmount).not.toBeNull();
    expect(accounts.find((a) => a.id === byName['Cloud storage']!.accountId)!.currencyCode).toBe('USD');
    for (const account of accounts) {
      expect((await checkInvariant(env.DB, { accountId: account.id })).ok, account.id).toBe(true);
    }
  });
});
