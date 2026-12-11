import Big from 'big.js';
import { beforeEach, describe, expect, it } from 'vitest';

import { resetDatabase, signUp, type Client } from './helpers';

let alice: Client;

beforeEach(async () => {
  await resetDatabase();
  alice = await signUp('alice@example.com');
  const account = await alice.json('/api/accounts', {
    body: { name: 'Wallet', currencyCode: 'USD', initialBalance: '0' },
  });
  if (account.status !== 201) throw new Error(`no account: ${account.status}`);
});

const createPayee = async (name: string, aliases: string[] = [], client = alice) => {
  const { body } = await client.json<{ id: string }>('/api/payees', { body: { name } });
  if (aliases.length > 0) {
    const res = await client.json(`/api/payees/${body.id}/aliases`, { method: 'PUT', body: { aliases } });
    expect(res.status).toBe(200);
  }
  return body.id;
};

/** A file with one expense for each payee name; the amounts count up from 1 and tell the rows apart. */
const fileWith = (...payees: string[]) =>
  ['date,account,type,amount,payee', ...payees.map((payee, i) => `2026-01-10,Wallet,expense,${i + 1},${payee}`)].join(
    '\n',
  );

const importCsv = (csv: string, dryRun = false) => alice.json('/api/import/transactions', { body: { csv, dryRun } });

/** The payee of each imported row, in the order of the file. */
const importedPayees = async () => {
  const { body } = await alice.json<{ items: { amount: string; payeeId: string | null }[] }>('/api/transactions');
  return body.items.sort((a, b) => new Big(a.amount).cmp(b.amount)).map((row) => row.payeeId);
};

describe('the payee a name in a CSV file stands for', () => {
  it('is the payee of that name, not one that has it as an alias', async () => {
    await createPayee('Bakery', ['shop']);
    const shop = await createPayee('Shop');

    expect((await importCsv(fileWith('SHOP'))).status).toBe(201);

    expect(await importedPayees()).toEqual([shop]);
  });
});

const ignore = async (name: string, client = alice) =>
  expect((await client.json('/api/payees/ignored-names', { body: { name } })).status).toBe(201);

const payees = async () => (await alice.json<{ id: string; name: string }[]>('/api/payees')).body;

describe('a CSV import with ignored payee names', () => {
  it('creates no payee for them, and imports their rows with no payee', async () => {
    await ignore('Card Payment');
    await ignore('Żabka');

    const res = await importCsv(fileWith('Card Payment', '  card PAYMENT ', 'ŻABKA', 'Cafe'));

    expect(res).toMatchObject({ status: 201, body: { imported: 4 } });
    const created = await payees();
    expect(created.map((p) => p.name)).toEqual(['Cafe']);
    expect(await importedPayees()).toEqual([null, null, null, created[0]!.id]);
  });

  it('still links a name that stands for a payee or one of its aliases', async () => {
    await ignore('ATM');
    await ignore('POS');
    const atm = await createPayee('ATM');
    const bakery = await createPayee('Bakery', ['POS']);

    expect((await importCsv(fileWith('atm', 'pos'))).status).toBe(201);

    expect(await importedPayees()).toEqual([atm, bakery]);
    expect(await payees()).toHaveLength(2);
  });

  it('counts each ignored name once in the preview, and the import does what the preview says', async () => {
    await ignore('Card Payment');
    await ignore('Transfer');
    await ignore('ATM');
    await ignore('Not in the file');
    await createPayee('ATM');
    const csv = fileWith('Card Payment', 'CARD PAYMENT', 'Transfer', 'ATM', 'Cafe', '');

    const preview = await importCsv(csv, true);
    expect(preview.body).toMatchObject({ rows: 6, newPayees: 1, ignoredPayees: 2 });
    expect(await payees()).toHaveLength(1);

    expect((await importCsv(csv)).status).toBe(201);
    expect((await payees()).map((p) => p.name).sort()).toEqual(['ATM', 'Cafe']);
    expect((await importedPayees()).map((id) => id !== null)).toEqual([false, false, false, true, true, false]);
  });

  it('does not use another user’s list', async () => {
    const bob = await signUp('bob@example.com');
    await ignore('Cafe', bob);

    expect((await importCsv(fileWith('Cafe'), true)).body).toMatchObject({ newPayees: 1, ignoredPayees: 0 });
  });

  it('does not stop a payee of an ignored name being created by hand, and keeps the list', async () => {
    await ignore('Card Payment');
    const before = (await alice.json('/api/payees/ignored-names')).body;

    expect((await alice.json('/api/payees', { body: { name: 'Card Payment' } })).status).toBe(201);

    expect((await alice.json('/api/payees/ignored-names')).body).toEqual(before);
  });
});
