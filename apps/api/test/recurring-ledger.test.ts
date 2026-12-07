import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { checkInvariant } from '@mt/ledger';
import type { RecurringPaymentDto } from '@mt/shared';

import { recordDueRecurring } from '../src/lib/recurring';
import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
});

const createAccount = async (client: Client, initialBalance = '100'): Promise<string> => {
  const res = await client.json('/api/accounts', { body: { name: 'Wallet', currencyCode: 'USD', initialBalance } });
  expect(res.status).toBe(201);
  return res.body.id;
};

/** A monthly 40 "Rent" from 31 January 2026. */
const createRule = async (
  client: Client,
  accountId: string,
  body: Record<string, unknown> = {},
): Promise<RecurringPaymentDto> => {
  const res = await client.json<RecurringPaymentDto>('/api/recurring', {
    body: {
      name: 'Rent',
      accountId,
      type: 'expense',
      amount: '40',
      unit: 'month',
      startDate: '2026-01-31',
      ...body,
    },
  });
  expect(res.status).toBe(201);
  return res.body;
};

const record = async (client: Client, ruleId: string) => {
  const res = await client.json(`/api/recurring/${ruleId}/record`, { method: 'POST' });
  expect(res.body).toEqual({ recorded: 1 });
};

const listRules = async (client: Client) => (await client.json<RecurringPaymentDto[]>('/api/recurring')).body;

const transactionIds = async (client: Client) =>
  (await client.json<{ items: { id: string }[] }>('/api/transactions')).body.items.map((item) => item.id);

const trash = async (client: Client, id: string) => {
  expect((await client.request(`/api/transactions/${id}/trash`, { method: 'POST' })).status).toBe(204);
};

/** The occurrence marks and money fields of every transaction, trashed ones included, oldest first. */
const rows = async () =>
  (
    await env.DB.prepare(
      'SELECT id, amount, ref_amount, recurring_id, occurrence_date, deleted_at IS NOT NULL AS trashed FROM transactions ORDER BY time',
    ).all()
  ).results;
/** `list` as `rows` reads it once the marks of `ruleId` are cleared and nothing else changed. */
const withoutMarks = (list: Record<string, unknown>[], ruleId: string) =>
  list.map((row) => (row.recurring_id === ruleId ? { ...row, recurring_id: null, occurrence_date: null } : row));
const balances = async (accountId: string) =>
  (await alice.json(`/api/accounts/${accountId}`)).body as { currentBalance: string; refCurrentBalance: string };

describe('paymentCount', () => {
  it('counts the transactions of each rule that are not in the trash, wherever a rule is answered', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, accountId, { name: 'Gym' });
    expect(rent.paymentCount).toBe(0);

    await record(alice, rent.id);
    await record(alice, rent.id);
    const countOf = async () => Object.fromEntries((await listRules(alice)).map((r) => [r.name, r.paymentCount]));
    expect(await countOf()).toEqual({ Rent: 2, Gym: 0 });

    const [newest] = await transactionIds(alice);
    await trash(alice, newest!);
    await record(alice, gym.id);
    expect(await countOf()).toEqual({ Rent: 1, Gym: 1 });

    const patched = await alice.json<RecurringPaymentDto>(`/api/recurring/${rent.id}`, {
      method: 'PATCH',
      body: { name: 'Flat' },
    });
    expect(patched.body.paymentCount).toBe(1);
    const skipped = await alice.json<RecurringPaymentDto>(`/api/recurring/${rent.id}/skip`, { method: 'POST' });
    expect(skipped.body.paymentCount).toBe(1);
  });
});

describe('deleting a recurring payment', () => {
  it('keeps its transactions, trashed ones included, and only clears their occurrence marks', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, accountId, { name: 'Gym', amount: '5' });
    await record(alice, rent.id);
    await record(alice, rent.id);
    await record(alice, gym.id);
    const second = (await rows()).find((row) => row.occurrence_date === '2026-02-28')!;
    await trash(alice, second.id as string);

    const before = await rows();
    const balanceBefore = await balances(accountId);

    expect((await alice.request(`/api/recurring/${rent.id}`, { method: 'DELETE' })).status).toBe(204);

    expect(await rows()).toEqual(withoutMarks(before, rent.id));
    expect(await balances(accountId)).toEqual(balanceBefore);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
    expect((await listRules(alice)).map((r) => [r.name, r.paymentCount])).toEqual([['Gym', 1]]);
  });

  it("answers 404 for an unknown rule and for another user's, which keeps its marks", async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    await record(alice, rent.id);
    const bob = await signUp('bob@example.com');
    const before = await rows();

    for (const [client, id] of [
      [bob, rent.id],
      [alice, 'missing'],
    ] as const) {
      const res = await client.json(`/api/recurring/${id}`, { method: 'DELETE' });
      expect(res).toMatchObject({ status: 404, body: { error: 'NotFoundError' } });
    }

    expect(await rows()).toEqual(before);
    expect(await listRules(alice)).toHaveLength(1);
  });
});

describe('deleting an account that owns a recurring payment', () => {
  it('clears the marks of the payments moved to other accounts, trashed ones included', async () => {
    const accountId = await createAccount(alice);
    const otherId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, otherId, { name: 'Gym', amount: '5' });
    await record(alice, rent.id);
    await record(alice, rent.id);
    await record(alice, gym.id);
    for (const row of await rows()) {
      if (row.recurring_id !== rent.id) continue;
      const moved = await alice.request(`/api/transactions/${row.id}`, {
        method: 'PATCH',
        body: { accountId: otherId },
      });
      expect(moved.status).toBe(200);
    }
    const second = (await rows()).find((row) => row.occurrence_date === '2026-02-28')!;
    await trash(alice, second.id as string);

    const before = await rows();
    const balanceBefore = await balances(otherId);

    expect((await alice.request(`/api/accounts/${accountId}`, { method: 'DELETE' })).status).toBe(204);

    expect(await rows()).toEqual(withoutMarks(before, rent.id));
    expect(await balances(otherId)).toEqual(balanceBefore);
    expect(await checkInvariant(env.DB, { accountId: otherId })).toMatchObject({ ok: true });
    expect((await listRules(alice)).map((r) => [r.name, r.paymentCount])).toEqual([['Gym', 1]]);
  });
});

describe('restoring a backup', () => {
  it('clears the marks that point at a recurring payment the file does not have, and keeps the others', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    const gym = await createRule(alice, accountId, { name: 'Gym', amount: '5' });
    await record(alice, rent.id);
    await record(alice, rent.id);
    await record(alice, gym.id);
    const second = (await rows()).find((row) => row.occurrence_date === '2026-02-28')!;
    await trash(alice, second.id as string);

    const before = await rows();
    const balanceBefore = await balances(accountId);
    const backup = (await alice.json('/api/export/backup.json')).body;
    backup.data.recurringPayments = backup.data.recurringPayments.filter((r: { id: string }) => r.id !== rent.id);
    await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    alice = await signUp('alice@example.com');

    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);

    expect(await rows()).toEqual(withoutMarks(before, rent.id));
    // The restored account belongs to the new user, so only its balances compare.
    const { currentBalance, refCurrentBalance } = balanceBefore;
    expect(await balances(accountId)).toMatchObject({ currentBalance, refCurrentBalance });
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
    expect((await listRules(alice)).map((r) => [r.name, r.paymentCount])).toEqual([['Gym', 1]]);
  });
});

describe('skipping an occurrence', () => {
  const skip = (client: Client, ruleId: string) =>
    client.json<RecurringPaymentDto>(`/api/recurring/${ruleId}/skip`, { method: 'POST' });

  it('moves the cursor and answers the rule, writing no transaction', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);

    const res = await skip(alice, rent.id);

    expect(res).toEqual({ status: 200, body: { ...rent, nextDate: '2026-02-28' } });
    expect(await listRules(alice)).toEqual([res.body]);
    expect(await transactionIds(alice)).toEqual([]);
  });

  it("refuses an ended rule with nothing_to_record, and answers 404 for another user's rule", async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId, { endDate: '2026-02-01' });
    const bob = await signUp('bob@example.com');
    expect(await skip(bob, rent.id)).toMatchObject({ status: 404, body: { error: 'NotFoundError' } });

    expect((await skip(alice, rent.id)).body.nextDate).toBeNull();
    expect(await skip(alice, rent.id)).toEqual({ status: 409, body: { error: 'nothing_to_record' } });
  });

  it('applies skips that arrive together one after the other', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);

    const answers = await Promise.all([skip(alice, rent.id), skip(alice, rent.id)]);

    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect((await listRules(alice))[0]!.nextDate).toBe('2026-03-31');
  });
});

describe('moving the end date', () => {
  const patch = (client: Client, ruleId: string, body: Record<string, unknown>) =>
    client.json<RecurringPaymentDto>(`/api/recurring/${ruleId}`, { method: 'PATCH', body });

  /** A rule with 31 January and 28 February recorded; the next occurrence is 31 March. */
  const paidRule = async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    await record(alice, rent.id);
    await record(alice, rent.id);
    return { accountId, rent };
  };

  it('refuses a day that leaves paid occurrences after it, says how many and writes nothing', async () => {
    const { accountId, rent } = await paidRule();
    const before = await listRules(alice);

    expect(await patch(alice, rent.id, { endDate: '2026-01-31', name: 'Flat' })).toEqual({
      status: 409,
      body: { error: 'ConflictError', message: '1 occurrence after this date has a payment; unmatch it first' },
    });
    expect(await patch(alice, rent.id, { endDate: '2026-01-31' })).toMatchObject({ status: 409 });

    expect(await listRules(alice)).toEqual(before);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  /** The occurrence marks of every transaction, trashed ones included, oldest first. */
  const marks = async () =>
    (
      await env.DB.prepare('SELECT id, recurring_id, occurrence_date FROM transactions ORDER BY time').all<{
        id: string;
        recurring_id: string | null;
        occurrence_date: string | null;
      }>()
    ).results;

  it('takes the marks off trashed payments after it, so restoring one brings back an ordinary transaction', async () => {
    const { accountId, rent } = await paidRule();
    const [january, february] = await marks();
    await trash(alice, january!.id);
    await trash(alice, february!.id);

    const res = await patch(alice, rent.id, { endDate: '2026-01-31' });

    expect(res).toMatchObject({ status: 200, body: { endDate: '2026-01-31', nextDate: null, paymentCount: 0 } });
    expect(await marks()).toEqual([january, { id: february!.id, recurring_id: null, occurrence_date: null }]);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });

    for (const { id } of [january!, february!]) {
      expect((await alice.request(`/api/transactions/${id}/restore`, { method: 'POST' })).status).toBe(204);
    }
    // January is on the end date and pays its occurrence again; February no longer belongs to the rule.
    expect((await listRules(alice))[0]!.paymentCount).toBe(1);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('accepts a day with only unpaid occurrences after it, ending the rule when the next one falls after it', async () => {
    const { accountId, rent } = await paidRule();
    const paid = await marks();

    // 31 March, the next occurrence, is still within the end date.
    expect(await patch(alice, rent.id, { endDate: '2026-03-31' })).toMatchObject({
      status: 200,
      body: { endDate: '2026-03-31', nextDate: '2026-03-31', paymentCount: 2 },
    });
    // The last paid day itself leaves nothing paid after it.
    expect(await patch(alice, rent.id, { endDate: '2026-02-28' })).toMatchObject({
      status: 200,
      body: { endDate: '2026-02-28', nextDate: null, paymentCount: 2 },
    });
    expect(await marks()).toEqual(paid);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('counts every paid occurrence after the day, and only those of this rule', async () => {
    const { accountId, rent } = await paidRule();
    await record(alice, rent.id);
    const gym = await createRule(alice, accountId, { name: 'Gym' });
    await record(alice, gym.id);
    await record(alice, gym.id);

    expect(await patch(alice, rent.id, { endDate: '2026-01-31' })).toMatchObject({
      status: 409,
      body: { message: '2 occurrences after this date have payments; unmatch them first' },
    });
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  /**
   * `paidRule` ending 31 January with 28 February still paid, as older data and old backups can be. No request makes
   * such a rule, so the end date is written to the database.
   */
  const ruleWithPaymentAfterItsEnd = async () => {
    const paid = await paidRule();
    await env.DB.prepare("UPDATE recurring_payments SET end_date = '2026-01-31', next_date = NULL WHERE id = ?")
      .bind(paid.rent.id)
      .run();
    return paid;
  };

  it('saves other fields when the end date sent is the one the rule has, whatever is paid after it', async () => {
    const { accountId, rent } = await ruleWithPaymentAfterItsEnd();
    const paid = await marks();

    expect(await patch(alice, rent.id, { endDate: '2026-01-31', name: 'Flat' })).toMatchObject({
      status: 200,
      body: { name: 'Flat', endDate: '2026-01-31', paymentCount: 2 },
    });
    expect(await marks()).toEqual(paid);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('counts only the payments the user can still unmatch, and leaves the mark of one already after the end', async () => {
    const { accountId, rent } = await paidRule();
    await record(alice, rent.id);
    await env.DB.prepare("UPDATE recurring_payments SET end_date = '2026-02-28', next_date = NULL WHERE id = ?")
      .bind(rent.id)
      .run();
    const [january, february, march] = await marks();

    expect(await patch(alice, rent.id, { endDate: '2026-01-31' })).toMatchObject({
      status: 409,
      body: { message: '1 occurrence after this date has a payment; unmatch it first' },
    });
    const unmatched = await alice.request(`/api/recurring/${rent.id}/occurrences/2026-02-28/unmatch`, {
      method: 'POST',
    });
    expect(unmatched.status).toBe(200);

    expect(await patch(alice, rent.id, { endDate: '2026-01-31' })).toMatchObject({
      status: 200,
      body: { endDate: '2026-01-31', paymentCount: 2 },
    });
    expect(await marks()).toEqual([january, { ...february, recurring_id: null, occurrence_date: null }, march]);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it("answers 404 for another user's rule and 422 for a day before the start date", async () => {
    const { rent } = await paidRule();
    const bob = await signUp('bob@example.com');
    const before = await marks();

    expect(await patch(bob, rent.id, { endDate: '2026-01-31' })).toMatchObject({
      status: 404,
      body: { error: 'NotFoundError' },
    });
    expect(await patch(alice, rent.id, { endDate: '2026-01-30' })).toMatchObject({
      status: 422,
      body: { error: 'ValidationError', message: 'endDate must not be before startDate' },
    });
    expect(await marks()).toEqual(before);
  });
});

describe('extending an ended recurring payment', () => {
  const patch = async (ruleId: string, body: Record<string, unknown>) => {
    const res = await alice.json<RecurringPaymentDto>(`/api/recurring/${ruleId}`, { method: 'PATCH', body });
    expect(res.status).toBe(200);
    return res.body;
  };
  const setToday = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00.000Z`));

  // Signed up on the real clock; from here on "today" is 15 June 2026.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    setToday('2026-06-15');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A rule ending 28 February with both its occurrences recorded, so it has ended. */
  const endedRule = async (body: Record<string, unknown> = {}) => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId, { endDate: '2026-02-28', ...body });
    await record(alice, rent.id);
    await record(alice, rent.id);
    expect((await listRules(alice))[0]!.nextDate).toBeNull();
    return { accountId, rent };
  };

  it('restarts it at the first occurrence from today when the end date is cleared', async () => {
    const { rent } = await endedRule();

    // 30 June: June has no 31st, and the schedule is still the one of the start date.
    expect(await patch(rent.id, { endDate: null })).toMatchObject({ endDate: null, nextDate: '2026-06-30' });
    await record(alice, rent.id);
    expect((await listRules(alice))[0]!.nextDate).toBe('2026-07-31');
  });

  it('restarts it when the end date moves later, today included', async () => {
    const { rent } = await endedRule();
    setToday('2026-06-30');

    expect(await patch(rent.id, { endDate: '2026-12-31' })).toMatchObject({ nextDate: '2026-06-30' });
  });

  it('leaves it ended when the new end date is before the first occurrence from today, until it is moved again', async () => {
    const { rent } = await endedRule();

    expect(await patch(rent.id, { endDate: '2026-06-29' })).toMatchObject({ endDate: '2026-06-29', nextDate: null });
    expect(await patch(rent.id, { endDate: '2026-06-30' })).toMatchObject({ nextDate: '2026-06-30' });
  });

  it('records nothing for the days of the gap, also with auto-record', async () => {
    const { accountId, rent } = await endedRule({ autoRecord: true });
    await patch(rent.id, { endDate: null });

    expect(await recordDueRecurring(env, '2026-06-15')).toBe(0);
    expect(await recordDueRecurring(env, '2026-06-30')).toBe(1);
    expect((await rows()).map((row) => row.occurrence_date)).toEqual(['2026-01-31', '2026-02-28', '2026-06-30']);
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('gives a paused one its next date and keeps it paused', async () => {
    const { rent } = await endedRule({ autoRecord: true });
    await patch(rent.id, { status: 'paused' });

    expect(await patch(rent.id, { endDate: null })).toMatchObject({ status: 'paused', nextDate: '2026-06-30' });
    expect(await recordDueRecurring(env, '2026-06-30')).toBe(0);
  });

  it('changes nothing when the end date stays or moves earlier', async () => {
    const { rent } = await endedRule();

    expect(await patch(rent.id, { name: 'Flat' })).toMatchObject({ nextDate: null });
    expect(await patch(rent.id, { endDate: '2026-02-28' })).toMatchObject({ nextDate: null });
    expect(await patch(rent.id, { endDate: '2026-02-28', amount: '41' })).toMatchObject({ nextDate: null });
  });

  it('keeps the next date of a rule that has not ended, overdue as it may be', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId, { endDate: '2026-02-28' });

    expect(await patch(rent.id, { endDate: '2026-12-31' })).toMatchObject({ nextDate: '2026-01-31' });
    expect(await patch(rent.id, { endDate: null })).toMatchObject({ nextDate: '2026-01-31' });
  });

  it('does not offer again a day skipped before the rule ended', async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId, { startDate: '2026-05-31', endDate: '2026-06-30' });
    await record(alice, rent.id);
    // 30 June is still ahead of today when it is skipped, which ends the rule.
    expect((await alice.request(`/api/recurring/${rent.id}/skip`, { method: 'POST' })).status).toBe(200);

    expect(await patch(rent.id, { endDate: '2026-12-31' })).toMatchObject({ nextDate: '2026-07-31' });
  });

  /** No request leaves a payment after the end date, but older data and old backups can have one. */
  it('does not offer a day that a transaction already pays', async () => {
    setToday('2026-02-15');
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    await record(alice, rent.id);
    await record(alice, rent.id);
    await env.DB.prepare("UPDATE recurring_payments SET end_date = '2026-01-31', next_date = NULL WHERE id = ?")
      .bind(rent.id)
      .run();

    expect(await patch(rent.id, { endDate: null })).toMatchObject({ nextDate: '2026-03-31' });
  });
});

describe('changing the type of a transaction that pays an occurrence', () => {
  const patch = (id: string, body: Record<string, unknown>) =>
    alice.json(`/api/transactions/${id}`, { method: 'PATCH', body });
  const balanceOf = async (accountId: string) => (await alice.json(`/api/accounts/${accountId}`)).body.currentBalance;

  const payment = async () => {
    const accountId = await createAccount(alice);
    const rent = await createRule(alice, accountId);
    await record(alice, rent.id);
    const [id] = await transactionIds(alice);
    return { accountId, rent, id: id! };
  };
  const refusal = {
    status: 422,
    body: { error: 'ValidationError', message: 'unmatch it from its recurring payment first' },
  };

  it('is refused, also in the trash, and writes nothing', async () => {
    const { accountId, id } = await payment();

    expect(await patch(id, { type: 'income', amount: '7' })).toEqual(refusal);
    expect(await balanceOf(accountId)).toBe('60');
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });

    await trash(alice, id);
    expect(await patch(id, { type: 'income' })).toEqual(refusal);
    expect(await balanceOf(accountId)).toBe('100');
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });

  it('leaves every other field editable, also with the same type sent along', async () => {
    const { accountId, rent, id } = await payment();

    for (const body of [{ type: 'expense', amount: '45' }, { note: 'January' }, { time: '2026-02-02T12:00:00.000Z' }]) {
      expect(await patch(id, body)).toMatchObject({ status: 200 });
      expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
    }
    expect(await balanceOf(accountId)).toBe('55');
    expect((await listRules(alice)).find((r) => r.id === rent.id)!.paymentCount).toBe(1);
  });

  it('is allowed once the recurring payment is deleted', async () => {
    const { accountId, rent, id } = await payment();
    await alice.request(`/api/recurring/${rent.id}`, { method: 'DELETE' });

    expect(await patch(id, { type: 'income' })).toMatchObject({ status: 200, body: { type: 'income' } });
    expect(await balanceOf(accountId)).toBe('140');
    expect(await checkInvariant(env.DB, { accountId })).toMatchObject({ ok: true });
  });
});
