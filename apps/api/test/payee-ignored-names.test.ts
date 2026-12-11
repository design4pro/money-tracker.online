import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;
let bob: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  bob = await signUp('bob@example.com');
});

const add = (name: string, client = alice, force?: boolean) =>
  client.json('/api/payees/ignored-names', { body: { name, force } });

const list = async (client = alice) => (await client.json<any[]>('/api/payees/ignored-names')).body;

const names = async (client = alice) => (await list(client)).map((entry) => entry.name);

const remove = (id: string, client = alice) => client.request(`/api/payees/ignored-names/${id}`, { method: 'DELETE' });

describe('ignored payee names', () => {
  it('adds a name with 201 and lists the user’s names newest first', async () => {
    const first = await add('  CARD PAYMENT ');
    expect(first.status).toBe(201);
    expect(first.body).toEqual({ id: expect.any(String), name: 'CARD PAYMENT', createdAt: expect.any(String) });
    await add('Transfer');
    await add('ATM', bob);

    expect(await names()).toEqual(['Transfer', 'CARD PAYMENT']);
    expect((await list())[1]).toEqual(first.body);
    expect(await names(bob)).toEqual(['ATM']);
  });

  it('answers 200 with the existing entry to a repeat in any case or with surrounding spaces', async () => {
    const first = await add('Card Payment');

    const repeat = await add('  card PAYMENT  ');

    expect(repeat).toEqual({ status: 200, body: first.body });
    expect(await names()).toEqual(['Card Payment']);
  });

  it('matches letters outside ASCII without regard to case', async () => {
    const first = await add('Żabka');

    expect(await add('ŻABKA')).toEqual({ status: 200, body: first.body });
  });

  it('keeps one list per user', async () => {
    await add('ATM');

    expect((await add('ATM', bob)).status).toBe(201);
  });

  it('refuses a blank name with 422', async () => {
    expect((await add('   ')).status).toBe(422);
    expect(await list()).toEqual([]);
  });

  it('removes a name with 204, and answers 404 for an unknown id or another user’s', async () => {
    const { body } = await add('ATM');

    expect((await remove(body.id, bob)).status).toBe(404);
    expect((await remove('nope')).status).toBe(404);
    expect(await names()).toEqual(['ATM']);

    expect((await remove(body.id)).status).toBe(204);
    expect(await list()).toEqual([]);
    expect((await remove(body.id)).status).toBe(404);
  });
});

const createPayee = async (name: string, aliases: string[] = [], client = alice) => {
  const res = await client.json<{ id: string }>('/api/payees', { body: { name, aliases } });
  expect(res.status).toBe(201);
  return res.body.id;
};

const payeeNames = async (client = alice) =>
  (await client.json<{ name: string }[]>('/api/payees')).body.map((payee) => payee.name);

/** A transaction that names the payee, and an automation that sets it. */
const usePayee = async (payeeId: string) => {
  const account = await alice.json<{ id: string }>('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '100' },
  });
  const transaction = await alice.json<{ id: string }>('/api/transactions', {
    body: { accountId: account.body.id, type: 'expense', amount: '10', time: '2026-03-15T12:00:00.000Z', payeeId },
  });
  expect(transaction.status).toBe(201);
  const automation = await alice.json('/api/transaction-automations', {
    body: {
      name: 'Name the payee',
      conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['card'] }] },
      actions: [{ type: 'set_payee', payeeId }],
    },
  });
  expect(automation.status).toBe(201);
  return transaction.body.id;
};

const transactionPayee = async (id: string) => {
  const { body } = await alice.json<{ items: { id: string; payeeId: string | null }[] }>('/api/transactions');
  return body.items.find((row) => row.id === id)!.payeeId;
};

const automation = async () => (await alice.json<any[]>('/api/transaction-automations')).body[0];

describe('ignoring the name of a payee', () => {
  it.each([
    ['its name', ' card payment '],
    ['one of its aliases', 'pos purchase'],
  ])('answers 409 with the payee that has %s, and changes nothing', async (_what, name) => {
    const payee = await createPayee('Card Payment', ['POS PURCHASE']);
    const transaction = await usePayee(payee);

    expect(await add(name)).toEqual({ status: 409, body: { id: payee, name: 'Card Payment' } });

    expect(await list()).toEqual([]);
    expect(await payeeNames()).toEqual(['Card Payment']);
    expect(await transactionPayee(transaction)).toBe(payee);
    expect(await automation()).toMatchObject({ isEnabled: true, pausedReason: null });
  });

  it.each([
    ['its name', 'card payment'],
    ['one of its aliases', 'pos purchase'],
  ])('with force, adds the name and deletes the payee that has %s, as deleting it does', async (_what, name) => {
    const payee = await createPayee('Card Payment', ['POS PURCHASE']);
    await createPayee('Bakery');
    const transaction = await usePayee(payee);

    const res = await add(name, alice, true);

    expect(res).toMatchObject({ status: 201, body: { name } });
    expect(await names()).toEqual([name]);
    expect(await payeeNames()).toEqual(['Bakery']);
    expect(await transactionPayee(transaction)).toBeNull();
    expect(await automation()).toMatchObject({
      isEnabled: false,
      pausedReason: { kind: 'missing_reference', refType: 'payee', refId: payee, label: 'Card Payment' },
    });
  });

  it('prefers the payee of that name over one that has it as an alias', async () => {
    await createPayee('Bakery', ['shop']);
    const shop = await createPayee('Shop');

    expect((await add('shop')).body).toEqual({ id: shop, name: 'Shop' });
  });

  it('does not see another user’s payees, and never deletes them', async () => {
    await createPayee('Card Payment', [], bob);

    expect((await add('Card Payment', alice, true)).status).toBe(201);

    expect(await payeeNames(bob)).toEqual(['Card Payment']);
  });

  it('answers 200 for a name already on the list, even when a payee has it again', async () => {
    const first = await add('ATM');
    await createPayee('ATM');

    expect(await add('atm', alice, true)).toEqual({ status: 200, body: first.body });
    expect(await payeeNames()).toEqual(['ATM']);
  });
});

const deleteAndIgnore = (id: string, client = alice) =>
  client.json(`/api/payees/${id}/delete-and-ignore`, { method: 'POST' });

describe('POST /payees/:id/delete-and-ignore', () => {
  it('ignores the name and every alias, and deletes the payee as deleting it does', async () => {
    const payee = await createPayee('Card Payment', ['POS PURCHASE', 'Card 1234']);
    await createPayee('Bakery', ['BKRY']);
    const transaction = await usePayee(payee);

    expect(await deleteAndIgnore(payee)).toEqual({ status: 200, body: { addedCount: 3 } });

    expect((await names()).sort()).toEqual(['Card 1234', 'Card Payment', 'POS PURCHASE']);
    expect(await payeeNames()).toEqual(['Bakery']);
    expect(await transactionPayee(transaction)).toBeNull();
    expect(await automation()).toMatchObject({
      isEnabled: false,
      pausedReason: { refType: 'payee', refId: payee, label: 'Card Payment' },
    });
  });

  it('counts only the names it adds: not those on the list, nor two spellings of one twice', async () => {
    await add('pos purchase');
    const payee = await createPayee('Card Payment', ['POS PURCHASE', 'card payment', 'Card 1234']);

    expect((await deleteAndIgnore(payee)).body).toEqual({ addedCount: 2 });

    expect((await names()).sort()).toEqual(['Card 1234', 'Card Payment', 'pos purchase']);
  });

  it('answers 404 for an unknown payee or another user’s, and changes nothing', async () => {
    const payee = await createPayee('Card Payment', ['POS PURCHASE']);

    expect((await deleteAndIgnore(payee, bob)).status).toBe(404);
    expect((await deleteAndIgnore('nope')).status).toBe(404);

    expect(await payeeNames()).toEqual(['Card Payment']);
    expect(await list()).toEqual([]);
    expect(await list(bob)).toEqual([]);
  });
});

describe('ignored payee names and the account’s data', () => {
  const backupOf = async (client: Client) => (await (await client.request('/api/export/backup.json')).json()) as any;

  const deleteAlice = async () => {
    const res = await alice.json('/api/account/delete', { body: { confirmEmail: 'alice@example.com' } });
    expect(res.status).toBeLessThan(300);
  };

  const restore = async (backup: unknown) => {
    expect((await alice.json('/api/import/backup', { body: backup })).status).toBe(201);
  };

  const stored = async () =>
    (await env.DB.prepare('SELECT name FROM payee_ignored_names ORDER BY name').all<{ name: string }>()).results.map(
      (row) => row.name,
    );

  it('are exported with the backup, removed with the account and restored with it', async () => {
    await createPayee('Bakery');
    await add('CARD PAYMENT');
    await add('Transfer');
    await add('ATM', bob);
    const before = await list();

    const backup = await backupOf(alice);
    expect(backup.data.payeeIgnoredNames.map((row: any) => row.name).sort()).toEqual(['CARD PAYMENT', 'Transfer']);

    await deleteAlice();
    expect(await stored()).toEqual(['ATM']);

    alice = await signUp('alice@example.com');
    await restore(backup);

    expect(await list()).toEqual(before);
    expect(await payeeNames()).toEqual(['Bakery']);
    expect(await names(bob)).toEqual(['ATM']);
  });

  it('are matched by their name after a restore, whatever the file says the compared form is', async () => {
    await add('CARD PAYMENT');
    const backup = await backupOf(alice);
    backup.data.payeeIgnoredNames[0].normalizedName = 'something else';
    await deleteAlice();
    alice = await signUp('alice@example.com');

    await restore(backup);

    expect((await add('card payment')).status).toBe(200);
  });

  it('are none after restoring a backup from before they existed', async () => {
    await createPayee('Bakery');
    const backup = await backupOf(alice);
    delete backup.data.payeeIgnoredNames;
    await deleteAlice();
    alice = await signUp('alice@example.com');

    await restore(backup);

    expect(await list()).toEqual([]);
    expect(await payeeNames()).toEqual(['Bakery']);
  });

  it('are replaced by the backup’s when a new account that already ignores names restores it', async () => {
    await add('CARD PAYMENT');
    const backup = await backupOf(alice);
    await deleteAlice();
    alice = await signUp('alice@example.com');
    await add('card payment');
    await add('Typed before restoring');

    await restore(backup);

    expect(await names()).toEqual(['CARD PAYMENT']);
  });
});
