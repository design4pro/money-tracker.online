import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { beforeEach, describe, expect, it } from 'vitest';

import migration0021 from '../migrations/0021_eager_siren.sql?raw';
import migration0027 from '../migrations/0027_little_bloodscream.sql?raw';
import { normalizeMoney } from '../src/money';
import * as schema from '../src/schema';

const db = drizzle(env.DB, { schema });

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM budget_line_notes'),
    env.DB.prepare('DELETE FROM budget_assignments'),
    env.DB.prepare('DELETE FROM budget_lines'),
    env.DB.prepare('DELETE FROM budget_line_groups'),
    env.DB.prepare('DELETE FROM transaction_groups'),
    env.DB.prepare('DELETE FROM trackers'),
    env.DB.prepare('DELETE FROM transaction_templates'),
    env.DB.prepare('DELETE FROM transaction_automations'),
    env.DB.prepare('DELETE FROM tags'),
    env.DB.prepare('DELETE FROM payees'),
    env.DB.prepare('DELETE FROM balances'),
    env.DB.prepare('DELETE FROM transactions'),
    env.DB.prepare('DELETE FROM accounts'),
    env.DB.prepare('DELETE FROM categories'),
    env.DB.prepare('DELETE FROM exchange_rates'),
    env.DB.prepare('DELETE FROM currencies'),
  ]);
  await db.insert(schema.currencies).values([
    { code: 'USD', name: 'US Dollar' },
    { code: 'PLN', name: 'Polish Zloty' },
  ]);
});

async function createAccount(overrides: Partial<typeof schema.accounts.$inferInsert> = {}) {
  const [account] = await db
    .insert(schema.accounts)
    .values({ userId: 'u1', name: 'Wallet', currencyCode: 'USD', ...overrides })
    .returning();
  return account!;
}

describe('normalizeMoney', () => {
  it('canonicalizes decimals', () => {
    expect(normalizeMoney('1.50')).toBe('1.5');
    expect(normalizeMoney('-0')).toBe('0');
    expect(normalizeMoney('000012')).toBe('12');
  });

  it('accepts the DECIMAL(36,18) extremes', () => {
    expect(normalizeMoney('999999999999999999.999999999999999999')).toBe('999999999999999999.999999999999999999');
    expect(normalizeMoney('0.000000000000000001')).toBe('0.000000000000000001');
  });

  it.each(['', 'abc', '1e5', '1,5', '.5', '1.', '1000000000000000000', '0.1234567890123456789', ' 1'])(
    'rejects %j',
    (value) => {
      expect(() => normalizeMoney(value)).toThrow(RangeError);
    },
  );
});

describe('accounts', () => {
  it('applies defaults and generates an id', async () => {
    const account = await createAccount();
    expect(account.id).toMatch(/^[0-9a-f]{32}$/);
    expect(account).toMatchObject({
      category: 'general',
      status: 'active',
      currentBalance: '0',
      initialBalance: '0',
      version: 0,
      excludeFromStats: false,
    });
    expect(account.createdAt).toBeInstanceOf(Date);
  });

  it('round-trips 18-digit money exactly', async () => {
    const account = await createAccount({ currentBalance: '123456789012345678.000000000000000001' });
    const [row] = await db.select().from(schema.accounts).where(eq(schema.accounts.id, account.id));
    expect(row!.currentBalance).toBe('123456789012345678.000000000000000001');
  });

  it('rejects an invalid money value before it reaches the database', async () => {
    await expect(createAccount({ currentBalance: '1e5' })).rejects.toThrow();
  });

  it('rejects an unknown currency (foreign key)', async () => {
    await expect(createAccount({ currencyCode: 'XXX' })).rejects.toThrow();
  });

  it('rejects a negative version (check constraint)', async () => {
    await expect(createAccount({ version: -1 })).rejects.toThrow();
  });
});

describe('transactions and balances', () => {
  const tx = (accountId: string) => ({
    userId: 'u1',
    accountId,
    currencyCode: 'USD',
    amount: '10.5',
    refAmount: '10.5',
    type: 'expense' as const,
    time: new Date('2026-01-02T03:04:05.678Z'),
  });

  it('stores a transaction with defaults and keeps millisecond time', async () => {
    const account = await createAccount();
    const [row] = await db.insert(schema.transactions).values(tx(account.id)).returning();
    expect(row).toMatchObject({
      isPlanned: false,
      deletedAt: null,
      transferNature: 'not_transfer',
      paymentType: 'creditCard',
    });
    expect(row!.time.toISOString()).toBe('2026-01-02T03:04:05.678Z');
  });

  it('rejects a transaction for a missing account', async () => {
    await expect(db.insert(schema.transactions).values(tx('missing'))).rejects.toThrow();
  });

  it('deletes transactions and balances together with their account', async () => {
    const account = await createAccount();
    await db.insert(schema.transactions).values(tx(account.id));
    await db.insert(schema.balances).values({ accountId: account.id, date: '2026-01-02', amount: '5' });
    await db.delete(schema.accounts).where(eq(schema.accounts.id, account.id));
    expect(await db.select().from(schema.transactions)).toHaveLength(0);
    expect(await db.select().from(schema.balances)).toHaveLength(0);
  });

  it('allows one balance row per account per day', async () => {
    const account = await createAccount();
    await db.insert(schema.balances).values({ accountId: account.id, date: '2026-01-02', amount: '5' });
    await expect(
      db.insert(schema.balances).values({ accountId: account.id, date: '2026-01-02', amount: '6' }),
    ).rejects.toThrow();
  });
});

describe('categories and exchange rates', () => {
  it('nulls the parent when the parent category is deleted', async () => {
    const [parent] = await db
      .insert(schema.categories)
      .values({ userId: 'u1', name: 'Food', color: '#fff' })
      .returning();
    const [child] = await db
      .insert(schema.categories)
      .values({ userId: 'u1', name: 'Coffee', color: '#000', parentId: parent!.id })
      .returning();
    await db.delete(schema.categories).where(eq(schema.categories.id, parent!.id));
    const [row] = await db.select().from(schema.categories).where(eq(schema.categories.id, child!.id));
    expect(row!.parentId).toBeNull();
  });

  it('keeps one rate per pair per day', async () => {
    const rate = { baseCode: 'USD', quoteCode: 'PLN', date: '2026-01-02', rate: '3.912345678901234567' };
    await db.insert(schema.exchangeRates).values(rate);
    await expect(db.insert(schema.exchangeRates).values({ ...rate, rate: '4' })).rejects.toThrow();
    const [row] = await db.select().from(schema.exchangeRates);
    expect(row!.rate).toBe('3.912345678901234567');
  });
});

describe('user settings', () => {
  it('leaves credit limits out of the statistics until the user turns it on', async () => {
    await db.insert(schema.userSettings).values({ userId: 'u-settings' });
    const [row] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, 'u-settings'));
    expect(row?.includeCreditLimitInStats).toBe(false);
  });

  it('gives a new row an empty preferences document', async () => {
    await db.insert(schema.userSettings).values({ userId: 'u-prefs' });
    const [row] = await db.select().from(schema.userSettings).where(eq(schema.userSettings.userId, 'u-prefs'));
    expect(row?.preferences).toBe('{}');
  });
});

describe('passkey', () => {
  it('stores a credential id once, whoever registers it', async () => {
    await env.DB.batch([env.DB.prepare('DELETE FROM passkey'), env.DB.prepare('DELETE FROM user')]);
    const now = new Date();
    await db
      .insert(schema.user)
      .values(['u1', 'u2'].map((id) => ({ id, name: id, email: `${id}@example.com`, createdAt: now, updatedAt: now })));
    const add = (id: string, userId: string) =>
      db.insert(schema.passkey).values({
        id,
        userId,
        credentialID: 'cred',
        publicKey: 'key',
        counter: 0,
        deviceType: 'singleDevice',
        backedUp: false,
      });
    await add('p1', 'u1');

    await expect(add('p2', 'u2').run()).rejects.toMatchObject({
      cause: { message: expect.stringContaining('UNIQUE constraint failed: passkey.credential_id') },
    });
  });
});

describe('transaction groups', () => {
  async function seed() {
    const account = await createAccount();
    const base = {
      userId: 'u1',
      accountId: account.id,
      currencyCode: 'USD',
      amount: '1',
      refAmount: '1',
      type: 'expense' as const,
      time: new Date('2026-01-02T03:04:05.678Z'),
    };
    const txs = await db.insert(schema.transactions).values([base, base]).returning({ id: schema.transactions.id });
    const [group] = await db.insert(schema.transactionGroups).values({ userId: 'u1', name: 'Trip' }).returning();
    return { txs, group: group! };
  }
  const itemCount = async () => (await db.select().from(schema.transactionGroupItems)).length;

  it('refuses a second group for one transaction', async () => {
    const { txs, group } = await seed();
    const [other] = await db.insert(schema.transactionGroups).values({ userId: 'u1', name: 'Home' }).returning();
    await db.insert(schema.transactionGroupItems).values({ transactionId: txs[0]!.id, groupId: group.id });

    await expect(
      db.insert(schema.transactionGroupItems).values({ transactionId: txs[0]!.id, groupId: other!.id }).run(),
    ).rejects.toMatchObject({
      cause: { message: expect.stringContaining('UNIQUE constraint failed: transaction_group_items.transaction_id') },
    });
  });

  it('removes items when their transaction or their group is deleted', async () => {
    const { txs, group } = await seed();
    await db.insert(schema.transactionGroupItems).values(txs.map((t) => ({ transactionId: t.id, groupId: group.id })));

    await db.delete(schema.transactions).where(eq(schema.transactions.id, txs[0]!.id));
    expect(await itemCount()).toBe(1);

    await db.delete(schema.transactionGroups).where(eq(schema.transactionGroups.id, group.id));
    expect(await itemCount()).toBe(0);
  });
});

describe('trackers', () => {
  it('ships a migration that only creates tables and indexes, so it keeps every existing row', () => {
    const statements = migration0021
      .split('--> statement-breakpoint')
      .map((statement) => statement.trim())
      .filter(Boolean);
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) expect(statement).toMatch(/^CREATE (TABLE|INDEX|UNIQUE INDEX) /);
  });

  async function seed() {
    const account = await createAccount();
    const [category] = await db
      .insert(schema.categories)
      .values({ userId: 'u1', name: 'Food', color: '#112233' })
      .returning();
    const base = {
      userId: 'u1',
      accountId: account.id,
      currencyCode: 'USD',
      amount: '1',
      refAmount: '1',
      type: 'expense' as const,
      time: new Date('2026-01-02T03:04:05.678Z'),
    };
    const [tx] = await db.insert(schema.transactions).values(base).returning();
    const [tracker] = await db
      .insert(schema.trackers)
      .values({ userId: 'u1', name: 'Groceries', autoAdd: true, limitAmount: '100', limitCurrencyCode: 'USD' })
      .returning();
    await db.insert(schema.trackerCategories).values({ trackerId: tracker!.id, categoryId: category!.id });
    await db.insert(schema.trackerTransactions).values({ trackerId: tracker!.id, transactionId: tx!.id });
    return { tx: tx!, tracker: tracker!, category: category! };
  }
  const links = async () => ({
    categories: (await db.select().from(schema.trackerCategories)).length,
    transactions: (await db.select().from(schema.trackerTransactions)).length,
  });

  it('stores a tracker with its defaults', async () => {
    const { tracker } = await seed();
    expect(tracker).toMatchObject({ autoAdd: true, startDate: null, endDate: null, archivedAt: null });
    const [link] = await db.select().from(schema.trackerTransactions);
    expect(link!.excluded).toBe(false);
  });

  it('drops its links and categories with the tracker, and keeps the transaction', async () => {
    const { tx, tracker } = await seed();
    await db.delete(schema.trackers).where(eq(schema.trackers.id, tracker.id));
    expect(await links()).toEqual({ categories: 0, transactions: 0 });
    expect(await db.select().from(schema.transactions).where(eq(schema.transactions.id, tx.id))).toHaveLength(1);
  });

  it('drops the link of a deleted transaction and the rule of a deleted category', async () => {
    const { tx, category, tracker } = await seed();
    await db.delete(schema.transactions).where(eq(schema.transactions.id, tx.id));
    expect(await links()).toEqual({ categories: 1, transactions: 0 });
    await db.delete(schema.categories).where(eq(schema.categories.id, category.id));
    expect(await links()).toEqual({ categories: 0, transactions: 0 });
    expect(await db.select().from(schema.trackers).where(eq(schema.trackers.id, tracker.id))).toHaveLength(1);
  });
});

describe('transaction templates', () => {
  const insertTemplate = (
    userId: string,
    name: string,
    extra: Partial<typeof schema.transactionTemplates.$inferInsert> = {},
  ) =>
    db
      .insert(schema.transactionTemplates)
      .values({ userId, name, type: 'expense', ...extra })
      .returning()
      .then(([row]) => row!);

  it('refuses a second template with the same name for one user, and allows it for another', async () => {
    await insertTemplate('u1', 'Coffee run');

    await expect(insertTemplate('u1', 'Coffee run')).rejects.toMatchObject({
      cause: { message: expect.stringContaining('UNIQUE constraint failed: transaction_templates.user_id') },
    });
    expect((await insertTemplate('u2', 'Coffee run')).userId).toBe('u2');
  });

  it('removes the link when its tag or its template is deleted, and nulls the payee when it is deleted', async () => {
    const [tag] = await db.insert(schema.tags).values({ userId: 'u1', name: 'Work' }).returning();
    const [payee] = await db.insert(schema.payees).values({ userId: 'u1', name: 'Cafe' }).returning();
    const template = await insertTemplate('u1', 'Coffee run', { payeeId: payee!.id });
    await db.insert(schema.transactionTemplateTags).values({ templateId: template.id, tagId: tag!.id });
    const links = async () => (await db.select().from(schema.transactionTemplateTags)).length;

    await db.delete(schema.tags).where(eq(schema.tags.id, tag!.id));
    expect(await links()).toBe(0);

    await db.delete(schema.payees).where(eq(schema.payees.id, payee!.id));
    const [after] = await db
      .select()
      .from(schema.transactionTemplates)
      .where(eq(schema.transactionTemplates.id, template.id));
    expect(after!.payeeId).toBeNull();

    const [tag2] = await db.insert(schema.tags).values({ userId: 'u1', name: 'Home' }).returning();
    await db.insert(schema.transactionTemplateTags).values({ templateId: template.id, tagId: tag2!.id });
    await db.delete(schema.transactionTemplates).where(eq(schema.transactionTemplates.id, template.id));
    expect(await links()).toBe(0);
  });

  it('nulls the account and the category when they are deleted', async () => {
    const account = await createAccount();
    const [category] = await db
      .insert(schema.categories)
      .values({ userId: 'u1', name: 'Food', color: '#ff0000' })
      .returning();
    const template = await insertTemplate('u1', 'Lunch', {
      accountId: account.id,
      amount: '10',
      categoryId: category!.id,
    });

    await db.delete(schema.categories).where(eq(schema.categories.id, category!.id));
    await db.delete(schema.accounts).where(eq(schema.accounts.id, account.id));

    const [after] = await db
      .select()
      .from(schema.transactionTemplates)
      .where(eq(schema.transactionTemplates.id, template.id));
    expect(after).toMatchObject({ accountId: null, categoryId: null, amount: '10' });
  });
});

describe('budget line groups and notes', () => {
  async function seed() {
    const [group] = await db.insert(schema.budgetLineGroups).values({ userId: 'u1', name: 'Bills' }).returning();
    const [line] = await db
      .insert(schema.budgetLines)
      .values({ userId: 'u1', name: 'Rent', groupId: group!.id })
      .returning();
    return { group: group!, line: line! };
  }

  it('ungroups a line when its group is deleted and keeps the line', async () => {
    const { group, line } = await seed();
    await db.insert(schema.budgetAssignments).values({ lineId: line.id, month: '2026-01', amount: '10' });

    await db.delete(schema.budgetLineGroups).where(eq(schema.budgetLineGroups.id, group.id));

    const [after] = await db.select().from(schema.budgetLines).where(eq(schema.budgetLines.id, line.id));
    expect(after?.groupId).toBeNull();
    expect(await db.select().from(schema.budgetAssignments)).toHaveLength(1);
  });

  it('drops a line note with its line, and keeps one note per line and month', async () => {
    const { line } = await seed();
    await db.insert(schema.budgetLineNotes).values({ lineId: line.id, month: '2026-01', note: 'a' });
    await expect(
      db.insert(schema.budgetLineNotes).values({ lineId: line.id, month: '2026-01', note: 'b' }).run(),
    ).rejects.toBeDefined();

    await db.delete(schema.budgetLines).where(eq(schema.budgetLines.id, line.id));
    expect(await db.select().from(schema.budgetLineNotes)).toHaveLength(0);
  });
});

describe('transaction automations', () => {
  const insertAutomation = (extra: Partial<typeof schema.transactionAutomations.$inferInsert> = {}) =>
    db
      .insert(schema.transactionAutomations)
      .values({
        userId: 'u1',
        name: 'Fuel',
        position: 0,
        conditions: '{"match":"all","items":[]}',
        actions: '[]',
        ...extra,
      })
      .returning()
      .then(([row]) => row!);

  it('applies with the defaults of a new, enabled automation that never fired', async () => {
    const row = await insertAutomation();

    expect(row).toMatchObject({ isEnabled: true, matchCount: 0, lastMatchedAt: null, pausedReason: null });
    expect(row.id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('refuses a negative position and a negative match count', async () => {
    await expect(insertAutomation({ position: -1 })).rejects.toMatchObject({
      cause: { message: expect.stringContaining('CHECK constraint failed') },
    });
    await expect(insertAutomation({ matchCount: -1 })).rejects.toMatchObject({
      cause: { message: expect.stringContaining('CHECK constraint failed') },
    });
  });

  it('allows two automations at one position, so a delete or a race leaves nothing to collide with', async () => {
    await insertAutomation({ name: 'a', position: 3 });
    await insertAutomation({ name: 'b', position: 3 });

    expect(await db.select().from(schema.transactionAutomations)).toHaveLength(2);
  });
});

describe('original amount', () => {
  const insert = async (extra: Partial<typeof schema.transactions.$inferInsert>) => {
    const account = await createAccount();
    return db.insert(schema.transactions).values({
      userId: 'u1',
      accountId: account.id,
      currencyCode: 'USD',
      amount: '10',
      refAmount: '10',
      type: 'expense',
      time: new Date('2026-03-15T12:00:00.000Z'),
      ...extra,
    });
  };

  it('ships a migration that only adds columns, so it keeps every existing row', () => {
    // Rebuilding `transactions` would drop it, and D1 would then cascade the delete to its tags, splits and links.
    const statements = migration0027.split('--> statement-breakpoint').map((statement) => statement.trim());

    expect(statements).toHaveLength(2);
    for (const statement of statements) expect(statement).toMatch(/^ALTER TABLE `transactions` ADD /);
  });

  it('refuses an amount without a currency and a currency without an amount', async () => {
    for (const half of [{ originalAmount: '5' }, { originalCurrencyCode: 'PLN' }]) {
      await expect(insert(half)).rejects.toMatchObject({
        cause: { message: expect.stringContaining('CHECK constraint failed') },
      });
    }
  });

  it('refuses an unknown currency', async () => {
    await expect(insert({ originalAmount: '5', originalCurrencyCode: 'XXX' })).rejects.toMatchObject({
      cause: { message: expect.stringContaining('FOREIGN KEY constraint failed') },
    });
  });
});
