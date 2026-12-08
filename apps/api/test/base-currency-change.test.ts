import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LedgerDO } from '../src/ledger-do';
import { ACCOUNTS_PER_RUN, CHANGE_KEY, STEP_BACKOFF_MS, type ChangeRecord } from '../src/lib/base-currency';
import { getDb } from '../src/lib/db';
import { storeRates } from '../src/lib/rates';
import { countingD1, finishChange, resetDatabase, resetLedger, signUp, type Client } from './helpers';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 2);
/** Noon of the day `offset` days after the first stored rate. */
const at = (offset: number) => START + offset * DAY + 12 * 3_600_000;
/** Units of USD per 1 EUR; PLN is 4 and GBP 2 on every day, so every conversion below is exact. */
const usdPerEur = (offset: number) => (offset < 3 ? 2 : 4);
const RATE_DAYS = 370;

const used: string[] = [];
/** Names a user (and its LedgerDO) so the test can clean up after itself. */
const track = (name: string) => {
  used.push(name);
  return name;
};
let sequence = 0;

async function storeTestRates() {
  const day = (offset: number) => new Date(START + offset * DAY).toISOString().slice(0, 10);
  const rates = [];
  for (let offset = 0; offset < RATE_DAYS; offset++) {
    rates.push({ baseCode: 'EUR', quoteCode: 'PLN', date: day(offset), rate: '4' });
    rates.push({ baseCode: 'EUR', quoteCode: 'USD', date: day(offset), rate: String(usdPerEur(offset)) });
    rates.push({ baseCode: 'EUR', quoteCode: 'GBP', date: day(offset), rate: '2' });
  }
  await storeRates(getDb(env.DB), 'test', rates);
}

interface SeedOptions {
  accounts?: number;
  /** Days of one transaction per account; at least 8 for the transfers. */
  days?: number;
  /** The last account has no transaction, so it can be removed. */
  emptyLast?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const accountId = (tag: string, n: number) => `${tag}-a${pad(n)}`;

/**
 * A ledger whose base-currency values are all placeholders: accounts in USD, GBP and PLN in turn, a daily transaction
 * each, a USD to GBP transfer from the first account and a PLN to USD transfer into it from the last non-empty one
 * (so the income leg sits in an account that is converted before its source), and one USD income dated before the
 * first stored rate, which has none. Nothing is saved as the base currency. Returns the account ids in order.
 */
async function seedLedger(userId: string, tag: string, options: SeedOptions = {}): Promise<string[]> {
  const { accounts = 27, days = 8, emptyLast = false } = options;
  const currency = (n: number) => ['USD', 'GBP', 'PLN'][(n - 1) % 3]!;
  const ids = Array.from({ length: accounts }, (_, i) => accountId(tag, i + 1));
  const lastWithRows = emptyLast ? accounts - 1 : accounts;

  const accountRows = ids.map((id, i) => {
    const limit = (i + 1) % 5 === 0 ? '50' : '0';
    return env.DB.prepare(
      `INSERT INTO accounts (id, user_id, name, currency_code, initial_balance, ref_initial_balance, credit_limit,
                             ref_credit_limit, created_at)
       VALUES (?, ?, ?, ?, '100', '100', ?, ?, ?)`,
    ).bind(id, userId, `acc${i + 1}`, currency(i + 1), limit, limit, at(1));
  });
  for (let i = 0; i < accountRows.length; i += 50) await env.DB.batch(accountRows.slice(i, i + 50));

  const rows: Record<string, unknown>[] = [];
  const add = (
    id: string,
    n: number,
    type: 'income' | 'expense',
    amount: string,
    time: number,
    transferId: string | null = null,
  ) =>
    rows.push({
      id,
      user_id: userId,
      account_id: ids[n - 1],
      currency_code: currency(n),
      amount,
      ref_amount: '999',
      type,
      time,
      transfer_id: transferId,
    });
  for (let n = 1; n <= lastWithRows; n++) {
    for (let d = 0; d < days; d++)
      add(`${tag}-t${n}-${d}`, n, d % 2 ? 'income' : 'expense', String(10 + (d % 7)), at(d));
  }
  add(`${tag}-early`, 1, 'income', '5', START - DAY);
  if (days >= 8) {
    add(`${tag}-x1-out`, 1, 'expense', '100', at(5), `${tag}-x1`);
    add(`${tag}-x1-in`, 2, 'income', '80', at(5), `${tag}-x1`);
    add(`${tag}-x2-out`, lastWithRows, 'expense', '40', at(7), `${tag}-x2`);
    add(`${tag}-x2-in`, 1, 'income', '10', at(7), `${tag}-x2`);
  }
  for (let i = 0; i < rows.length; i += 1500) {
    await env.DB.prepare(
      `INSERT INTO transactions (id, user_id, account_id, currency_code, amount, ref_amount, type, time, transfer_id)
       SELECT json_extract(value, '$.id'), json_extract(value, '$.user_id'), json_extract(value, '$.account_id'),
              json_extract(value, '$.currency_code'), json_extract(value, '$.amount'),
              json_extract(value, '$.ref_amount'), json_extract(value, '$.type'), json_extract(value, '$.time'),
              json_extract(value, '$.transfer_id')
       FROM json_each(?)`,
    )
      .bind(JSON.stringify(rows.slice(i, i + 1500)))
      .run();
  }
  return ids;
}

/** Every base-currency value of a user, keyed by account name and transaction time so two users compare. */
async function snapshot(userId: string) {
  const [accounts, transactions, balances] = await env.DB.batch([
    env.DB.prepare(
      `SELECT name, ref_initial_balance, ref_current_balance, ref_credit_limit FROM accounts
       WHERE user_id = ? ORDER BY name`,
    ).bind(userId),
    env.DB.prepare(
      `SELECT a.name, t.time, t.type, t.amount, t.ref_amount FROM transactions t JOIN accounts a ON a.id = t.account_id
       WHERE t.user_id = ? ORDER BY a.name, t.time, t.type, t.amount, t.ref_amount`,
    ).bind(userId),
    env.DB.prepare(
      `SELECT a.name, b.date, b.amount FROM balances b JOIN accounts a ON a.id = b.account_id
       WHERE a.user_id = ? ORDER BY a.name, b.date`,
    ).bind(userId),
  ]);
  return { accounts: accounts!.results, transactions: transactions!.results, balances: balances!.results };
}

type Ledger = ReturnType<typeof env.LEDGER.getByName>;
type Writes = (ledger: Ledger, tag: string) => Promise<unknown>;

/**
 * What a revalue of an untouched copy gives: the same ledger under another user, converted with no other work in
 * between, and then given the same `after` writes.
 */
async function fromScratch(code: string, options: SeedOptions, after?: Writes) {
  const name = track(`ref-${++sequence}`);
  await seedLedger(name, name, options);
  const ledger = env.LEDGER.getByName(name);
  await ledger.changeBaseCurrency({ baseCurrencyCode: code });
  await finishChange(name);
  await after?.(ledger, name);
  return snapshot(name);
}

/** Fails every update of one account, so a change stops there and retries after its backoff. */
const hold = (id: string) =>
  env.DB.prepare(
    `CREATE TRIGGER hold_account BEFORE UPDATE ON accounts WHEN OLD.id = '${id}' BEGIN SELECT RAISE(ABORT, 'held'); END`,
  ).run();
const release = () => env.DB.prepare('DROP TRIGGER IF EXISTS hold_account').run();

/** Runs `body` inside the user's object, with its real instance and storage. */
const inside = <R>(name: string | Ledger, body: (instance: LedgerDO, state: DurableObjectState) => Promise<R>) =>
  runInDurableObject(typeof name === 'string' ? env.LEDGER.getByName(name) : name, (instance, state) =>
    body(instance as LedgerDO, state),
  );

/**
 * Runs `body` with the object's `setAlarm` turned into a count, so the alarm a step sets does not start the next run
 * on its own while the test reads what one run left. Returns the body's result and how many alarms were asked for.
 */
async function withoutAlarms<R>(state: DurableObjectState, body: () => Promise<R>) {
  const setAlarm = state.storage.setAlarm;
  let alarms = 0;
  (state.storage as { setAlarm: unknown }).setAlarm = async () => void alarms++;
  try {
    return { result: await body(), alarms };
  } finally {
    (state.storage as { setAlarm: unknown }).setAlarm = setAlarm;
  }
}

const recordOf = (name: string) => inside(name, (_instance, state) => state.storage.get<ChangeRecord>(CHANGE_KEY));
const alarmOf = (name: string) => inside(name, (_instance, state) => state.storage.getAlarm());

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`condition not met, last value ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Waits until a change has converted `count` accounts and is waiting on a failing one. */
const pausedAfter = (name: string, count: number) =>
  until(
    () => recordOf(name),
    (record) => record?.state === 'running' && record.accountsDone === count && record.attempts >= 1,
  );

const withBase = (userId: string, code: string) =>
  env.DB.prepare('INSERT INTO user_settings (user_id, base_currency_code) VALUES (?, ?)').bind(userId, code).run();

beforeEach(async () => {
  await resetDatabase();
  await storeTestRates();
});

afterEach(async () => {
  await release();
  await resetLedger(...used);
  used.length = 0;
});

describe('PUT /settings and GET /settings', () => {
  let alice: Client;
  const put = (body: Record<string, unknown>) => alice.json('/api/settings', { method: 'PUT', body });

  beforeEach(async () => {
    alice = await signUp('alice@example.com');
    track(alice.userId);
  });

  it('answers 202 with the status for a user with accounts and 200 done with none', async () => {
    const empty = await signUp('bob@example.com');
    track(empty.userId);
    const none = await empty.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    expect(none.status).toBe(200);
    expect(none.body).toMatchObject({ state: 'done', baseCurrencyCode: 'PLN', accountsDone: 0, accountsTotal: 0 });
    expect(await alarmOf(empty.userId)).toBeNull();

    await seedLedger(alice.userId, 'al', { accounts: 3 });
    const started = await put({ baseCurrencyCode: 'PLN' });
    expect(started.status).toBe(202);
    expect(started.body).toMatchObject({
      state: 'running',
      baseCurrencyCode: 'PLN',
      accountsDone: 0,
      accountsTotal: 3,
      skipped: 0,
      startedAt: expect.any(String),
    });
    await finishChange(alice.userId);
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: 'PLN',
      baseCurrencyChange: { state: 'done', accountsDone: 3, accountsTotal: 3 },
    });
  });

  it('answers 409 while a budget amount exists and 422 for an unknown currency, starting nothing', async () => {
    await withBase(alice.userId, 'USD');
    await seedLedger(alice.userId, 'al', { accounts: 2 });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO budget_lines (id, user_id, name, carry) VALUES ('l1', ?, 'Food', 'none')").bind(
        alice.userId,
      ),
      env.DB.prepare("INSERT INTO budget_assignments (line_id, month, amount) VALUES ('l1', '2026-01', '50')"),
    ]);
    const locked = await put({ baseCurrencyCode: 'PLN' });
    expect(locked.status).toBe(409);
    expect(locked.body).toEqual({ error: 'base_currency_locked_by_budget', count: 1 });
    expect((await put({ baseCurrencyCode: 'ZZZ' })).status).toBe(422);
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: 'USD',
      baseCurrencyChange: null,
    });
    expect(await alarmOf(alice.userId)).toBeNull();
  });

  it('answers 500 and leaves no record or alarm when the D1 batch throws', async () => {
    await seedLedger(alice.userId, 'al', { accounts: 2 });
    await env.DB.batch([
      env.DB.prepare("CREATE TRIGGER fail_insert BEFORE INSERT ON user_settings BEGIN SELECT RAISE(ABORT, 'f'); END"),
      env.DB.prepare("CREATE TRIGGER fail_update BEFORE UPDATE ON user_settings BEGIN SELECT RAISE(ABORT, 'f'); END"),
    ]);
    try {
      const failed = await put({ baseCurrencyCode: 'PLN' });
      expect(failed.status).toBe(500);
      expect(failed.body).toEqual({ error: 'internal_error' });
    } finally {
      await env.DB.batch([env.DB.prepare('DROP TRIGGER fail_insert'), env.DB.prepare('DROP TRIGGER fail_update')]);
    }
    expect(await recordOf(alice.userId)).toBeUndefined();
    expect(await alarmOf(alice.userId)).toBeNull();
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: null,
      baseCurrencyChange: null,
    });
  });

  it('puts the running change and its alarm back when the batch of a newer one throws', async () => {
    const ids = await seedLedger(alice.userId, 'al', { accounts: 6 });
    await hold(ids[3]!);
    const first = await put({ baseCurrencyCode: 'PLN' });
    expect(first.status).toBe(202);
    const paused = await pausedAfter(alice.userId, 3);

    await env.DB.batch([
      env.DB.prepare(
        "CREATE TRIGGER fail_eur_insert BEFORE INSERT ON user_settings WHEN NEW.base_currency_code = 'EUR' BEGIN SELECT RAISE(ABORT, 'f'); END",
      ),
      env.DB.prepare(
        "CREATE TRIGGER fail_eur_update BEFORE UPDATE ON user_settings WHEN NEW.base_currency_code = 'EUR' BEGIN SELECT RAISE(ABORT, 'f'); END",
      ),
    ]);
    try {
      expect((await put({ baseCurrencyCode: 'EUR' })).status).toBe(500);
    } finally {
      await env.DB.batch([
        env.DB.prepare('DROP TRIGGER fail_eur_insert'),
        env.DB.prepare('DROP TRIGGER fail_eur_update'),
      ]);
    }

    expect(await recordOf(alice.userId)).toEqual(paused);
    expect(await alarmOf(alice.userId)).not.toBeNull();
    expect((await alice.json('/api/settings')).body).toMatchObject({
      baseCurrencyCode: 'PLN',
      baseCurrencyChange: { state: 'running', baseCurrencyCode: 'PLN', startedAt: first.body.startedAt },
    });

    await release();
    await finishChange(alice.userId);
    expect(await env.LEDGER.getByName(alice.userId).baseCurrencyChange()).toMatchObject({
      state: 'done',
      baseCurrencyCode: 'PLN',
      accountsDone: 6,
    });
    expect(await snapshot(alice.userId)).toEqual(await fromScratch('PLN', { accounts: 6 }));
  });

  it('answers the running change for the same currency, 200 once it is done, and starts one for a stored currency without a record', async () => {
    const ids = await seedLedger(alice.userId, 'al', { accounts: 3 });
    await hold(ids[1]!);
    const first = await put({ baseCurrencyCode: 'PLN' });
    expect(first.status).toBe(202);
    const again = await put({ baseCurrencyCode: 'PLN' });
    expect(again.status).toBe(202);
    expect(again.body.startedAt).toBe(first.body.startedAt);

    await release();
    await finishChange(alice.userId);
    const done = await put({ baseCurrencyCode: 'PLN' });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ state: 'done', startedAt: first.body.startedAt });
    expect(await alarmOf(alice.userId)).toBeNull();

    // The currency is saved, as after a change made before this one existed, but nothing records a change.
    const carol = await signUp('carol@example.com');
    track(carol.userId);
    await seedLedger(carol.userId, 'ca', { accounts: 2 });
    await withBase(carol.userId, 'PLN');
    const legacy = await carol.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    expect(legacy.status).toBe(202);
    expect(legacy.body).toMatchObject({ state: 'running', accountsTotal: 2 });
  });
});

describe('the alarm', () => {
  it('converts a run of accounts, then the rest, counts a missing rate once and matches a revalue from scratch', async () => {
    const name = track('alarm-to-done');
    const ids = await seedLedger(name, name, { accounts: ACCOUNTS_PER_RUN + 2 });
    await withBase(name, 'PLN');
    const record: ChangeRecord = {
      baseCurrencyCode: 'PLN',
      startedAt: new Date().toISOString(),
      state: 'running',
      accountIds: ids,
      accountsDone: 0,
      skipped: 0,
      attempts: 0,
    };

    const afterRun = await inside(name, async (instance, state) => {
      await state.storage.put(CHANGE_KEY, record);
      const { alarms } = await withoutAlarms(state, () => instance.alarm());
      await state.storage.setAlarm(Date.now() + 3_600_000);
      return { record: await state.storage.get<ChangeRecord>(CHANGE_KEY), alarms };
    });
    expect(afterRun.record).toMatchObject({ state: 'running', accountsDone: ACCOUNTS_PER_RUN, skipped: 1 });
    expect(afterRun.alarms).toBeGreaterThan(0);

    await finishChange(name);
    expect(await env.LEDGER.getByName(name).baseCurrencyChange()).toMatchObject({
      state: 'done',
      accountsDone: ACCOUNTS_PER_RUN + 2,
      accountsTotal: ACCOUNTS_PER_RUN + 2,
      skipped: 1,
    });
    expect(await alarmOf(name)).toBeNull();

    const result = await snapshot(name);
    expect(result).toEqual(await fromScratch('PLN', { accounts: ACCOUNTS_PER_RUN + 2 }));
    // Worked by hand: 100 USD opening at 4/2, a daily mix at the day's rate, 100 PLN out, 40 PLN in from a PLN account,
    // and 999 for the income that has no rate.
    expect(result.accounts[0]).toMatchObject({ name: 'acc1', ref_initial_balance: '200', ref_current_balance: '1125' });
    // The GBP account's income leg takes the 100 USD that left acc1, at that day's rate.
    expect((result.accounts as { name: string }[]).find((a) => a.name === 'acc2')).toMatchObject({
      ref_current_balance: '294',
    });
  });

  it('continues from where a reset object left off', async () => {
    const name = track('resume');
    const ids = await seedLedger(name, name, { accounts: 12 });
    await hold(ids[6]!);
    await env.LEDGER.getByName(name).changeBaseCurrency({ baseCurrencyCode: 'PLN' });
    await pausedAfter(name, 6);
    await release();

    // A new object over the same storage, as after a reset: its constructor picks the running change up.
    await inside(name, async (_instance, state) => {
      new LedgerDO(state, env);
      await state.blockConcurrencyWhile(async () => {});
    });
    await finishChange(name);

    expect(await env.LEDGER.getByName(name).baseCurrencyChange()).toMatchObject({ state: 'done', accountsDone: 12 });
    expect(await snapshot(name)).toEqual(await fromScratch('PLN', { accounts: 12 }));
  });

  it('leaves the next step of a change that waits on a backoff to its alarm when the object restarts', async () => {
    const waiting = track('resume-backoff');
    const ready = track('resume-ready');
    const restart = async (name: string, attempts: number) => {
      const ids = await seedLedger(name, name, { accounts: 3 });
      await withBase(name, 'PLN');
      const record: ChangeRecord = {
        baseCurrencyCode: 'PLN',
        startedAt: new Date().toISOString(),
        state: 'running',
        accountIds: ids,
        accountsDone: 0,
        skipped: 0,
        attempts,
      };
      await inside(name, async (_instance, state) => {
        await state.storage.put(CHANGE_KEY, record);
        await state.storage.setAlarm(Date.now() + 3_600_000);
        new LedgerDO(state, env);
        await state.blockConcurrencyWhile(async () => {});
      });
    };
    await restart(waiting, 1);
    await restart(ready, 0);

    // The step of the change with nothing waiting is the control: it shows the wait below was long enough to see one.
    await until(
      () => recordOf(ready),
      (record) => (record?.accountsDone ?? 0) > 0,
    );
    expect(await recordOf(waiting)).toMatchObject({ accountsDone: 0, attempts: 1 });
  });

  it('keeps writes made between accounts, and an account created or removed meanwhile', async () => {
    const options = { accounts: 28, emptyLast: true };
    const interfere: Writes = async (ledger, tag) => {
      const time = new Date(at(6));
      await ledger.createTransaction({ accountId: accountId(tag, 1), type: 'expense', amount: '10', time });
      await ledger.createTransaction({ accountId: accountId(tag, 8), type: 'income', amount: '5', time });
      await ledger.createTransfer({
        fromAccountId: accountId(tag, 9),
        toAccountId: accountId(tag, 10),
        fromAmount: '30',
        toAmount: '20',
        time,
      });
      await ledger.updateTransaction({ id: `${tag}-t6-2`, amount: '40' });
      await ledger.setCreditLimit({ accountId: accountId(tag, 7), creditLimit: '70' });
      await ledger.createAccount({
        name: 'New',
        currencyCode: 'USD',
        category: 'general',
        initialBalance: '20',
        creditLimit: '0',
        excludeFromStats: false,
      });
      expect(await ledger.removeAccount(accountId(tag, 28))).toEqual({ ok: true });
    };

    const name = track('interleaved');
    const ids = await seedLedger(name, name, options);
    await hold(ids[4]!);
    const ledger = env.LEDGER.getByName(name);
    await ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' });
    await pausedAfter(name, 4);
    await interfere(ledger, name);
    await release();
    await finishChange(name);

    // The new account is not in the change; the removed one counts as done.
    expect(await ledger.baseCurrencyChange()).toMatchObject({ state: 'done', accountsDone: 28, accountsTotal: 28 });
    expect(await snapshot(name)).toEqual(await fromScratch('PLN', options, interfere));
  });

  it('lets a newer change win and stops a step that belongs to the older one', async () => {
    const name = track('newer');
    const ids = await seedLedger(name, name, { accounts: 12 });
    await hold(ids[4]!);
    const ledger = env.LEDGER.getByName(name);
    const first = await ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' });
    await pausedAfter(name, 4);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const { started, record } = await inside(ledger, async (instance, state) => {
      // The alarm reads the PLN change; the start queued right behind it replaces that change before its step runs.
      // No alarm is allowed to fire, so the EUR change can only have moved if the PLN steps went on into it.
      const { result: started } = await withoutAlarms(state, async () => {
        const run = instance.alarm();
        await new Promise((resolve) => setTimeout(resolve, 0));
        const start = instance.changeBaseCurrency({ baseCurrencyCode: 'EUR' });
        return (await Promise.all([run, start]))[1];
      });
      const record = await state.storage.get<ChangeRecord>(CHANGE_KEY);
      await state.storage.setAlarm(Date.now() + 3_600_000);
      return { started, record };
    });
    expect(first.ok && started.ok).toBe(true);
    if (!first.ok || !started.ok) return;
    expect(started.status).toMatchObject({ state: 'running', baseCurrencyCode: 'EUR', accountsDone: 0 });
    expect(started.status.startedAt).not.toBe(first.status.startedAt);
    // The PLN steps stopped without writing: none went on into the EUR change.
    expect(record).toMatchObject({
      baseCurrencyCode: 'EUR',
      startedAt: started.status.startedAt,
      state: 'running',
      accountsDone: 0,
      attempts: 0,
    });

    await release();
    await finishChange(name);
    expect(await ledger.baseCurrencyChange()).toMatchObject({
      state: 'done',
      baseCurrencyCode: 'EUR',
      accountsDone: 12,
    });
    expect(await snapshot(name)).toEqual(await fromScratch('EUR', { accounts: 12 }));
  });

  it('retries a failing account after each backoff, then fails the change and lets the user try again', async () => {
    const alice = await signUp('alice@example.com');
    track(alice.userId);
    const ids = await seedLedger(alice.userId, 'al', { accounts: 3 });
    const ledger = env.LEDGER.getByName(alice.userId);
    await hold(ids[1]!);
    const started = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    expect(started.status).toBe(202);

    for (let attempt = 1; attempt <= STEP_BACKOFF_MS.length; attempt++) {
      const record = await until(
        () => recordOf(alice.userId),
        (r) => r?.attempts === attempt,
      );
      expect(record).toMatchObject({ state: 'running', accountsDone: 1 });
      // Read the backoff and move the alarm away in one step, so the run below is the only one.
      const wait = await inside(ledger, async (_instance, state) => {
        const due = (await state.storage.getAlarm())!;
        await state.storage.setAlarm(Date.now() + 3_600_000);
        return due - Date.now();
      });
      expect(wait).toBeLessThanOrEqual(STEP_BACKOFF_MS[attempt - 1]!);
      expect(wait).toBeGreaterThan(STEP_BACKOFF_MS[attempt - 1]! - 1500);
      expect(await runDurableObjectAlarm(ledger)).toBe(true);
    }

    expect(await ledger.baseCurrencyChange()).toMatchObject({
      state: 'failed',
      error: 'revalue_failed',
      accountsDone: 1,
      accountsTotal: 3,
    });
    expect(await alarmOf(alice.userId)).toBeNull();

    await release();
    const retried = await alice.json('/api/settings', { method: 'PUT', body: { baseCurrencyCode: 'PLN' } });
    expect(retried.status).toBe(202);
    expect(retried.body.startedAt).not.toBe(started.body.startedAt);
    await finishChange(alice.userId);
    expect(await ledger.baseCurrencyChange()).toMatchObject({ state: 'done', accountsDone: 3, accountsTotal: 3 });
  });

  it('leaves no record or alarm after the user is deleted, and drops a change whose currency was replaced', async () => {
    const gone = track('deleted');
    const goneIds = await seedLedger(gone, gone, { accounts: 3 });
    await hold(goneIds[1]!);
    const goneLedger = env.LEDGER.getByName(gone);
    await goneLedger.changeBaseCurrency({ baseCurrencyCode: 'PLN' });
    await pausedAfter(gone, 1);
    expect(await alarmOf(gone)).not.toBeNull();
    await goneLedger.deleteAccount('gone@example.com');
    expect(await recordOf(gone)).toBeUndefined();
    expect(await alarmOf(gone)).toBeNull();
    await release();

    const replaced = track('replaced');
    const ids = await seedLedger(replaced, replaced, { accounts: 3 });
    await hold(ids[1]!);
    const ledger = env.LEDGER.getByName(replaced);
    await ledger.changeBaseCurrency({ baseCurrencyCode: 'PLN' });
    await pausedAfter(replaced, 1);
    // As after a restore that brought another currency back.
    await env.DB.prepare("UPDATE user_settings SET base_currency_code = 'USD' WHERE user_id = ?").bind(replaced).run();
    await release();
    await finishChange(replaced);
    expect(await ledger.baseCurrencyChange()).toBeNull();
    expect(await alarmOf(replaced)).toBeNull();
  });

  it('gives the same values when the step for an account runs twice', async () => {
    const name = track('repeated');
    const ids = await seedLedger(name, name, { accounts: 4 });
    await withBase(name, 'PLN');
    const record: ChangeRecord = {
      baseCurrencyCode: 'PLN',
      startedAt: new Date().toISOString(),
      state: 'running',
      accountIds: ids.slice(0, 2),
      accountsDone: 0,
      skipped: 0,
      attempts: 0,
    };
    const runOnce = () =>
      inside(name, async (instance, state) => {
        await state.storage.put(CHANGE_KEY, record);
        await instance.alarm();
        expect((await state.storage.get<ChangeRecord>(CHANGE_KEY))?.state).toBe('done');
      });
    await runOnce();
    const once = await snapshot(name);
    expect(once.accounts[0]).toMatchObject({ name: 'acc1', ref_current_balance: '1125' });
    await runOnce();
    expect(await snapshot(name)).toEqual(once);
  });

  it('makes a number of D1 calls per run that does not grow with the transactions', async () => {
    const callsOfOneRun = async (days: number) => {
      const name = track(`budget-${days}`);
      const ids = await seedLedger(name, name, { accounts: ACCOUNTS_PER_RUN, days });
      await withBase(name, 'PLN');
      return inside(name, async (_instance, state) => {
        const counted = countingD1(env.DB);
        const instance = new LedgerDO(state, Object.create(env, { DB: { value: counted.d1 } }) as typeof env);
        await state.storage.put(CHANGE_KEY, {
          baseCurrencyCode: 'PLN',
          startedAt: new Date().toISOString(),
          state: 'running',
          accountIds: ids,
          accountsDone: 0,
          skipped: 0,
          attempts: 0,
        } satisfies ChangeRecord);
        await withoutAlarms(state, () => instance.alarm());
        expect((await state.storage.get<ChangeRecord>(CHANGE_KEY))?.state).toBe('done');
        return counted.counter.calls;
      });
    };

    const short = await callsOfOneRun(30);
    const long = await callsOfOneRun(365);
    expect(long).toBe(short);
    // About thirteen calls an account, far from D1's 1000 queries per invocation.
    expect(long).toBeLessThan(ACCOUNTS_PER_RUN * 15);
    console.log(`D1 calls of one alarm run over ${ACCOUNTS_PER_RUN} accounts: 30 days = ${short}, 365 days = ${long}`);
  });
});
