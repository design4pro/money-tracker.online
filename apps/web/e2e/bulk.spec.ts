import { expect, test, type Page } from '@playwright/test';

import { api, at, createAccount, createTransaction, signUpByApi } from './api';
import { gotoHydrated, navigateTo, openFilters } from './helpers';

/** Signs up, adds Wallet (100) with two expenses through the API and returns their ids by note. */
async function seed(page: Page, notes: [amount: string, note: string][]): Promise<Record<string, string>> {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '100');
  const ids: Record<string, string> = {};
  for (const [amount, note] of notes) ids[note] = await createTransaction(client, { accountId, amount, note });
  return ids;
}

async function openTransactions(page: Page, query = ''): Promise<void> {
  await gotoHydrated(page, `/transactions${query}`);
  const heading = query.includes('trashed=true') ? 'Trash' : 'Transactions';
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
}

test('selected transactions are categorised together', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ]);
  await openTransactions(page);
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Beta/ })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Select all transactions on this page' }).check();
  const actions = page.getByRole('group', { name: 'Actions for selected transactions' });
  await expect(actions.getByText('2 selected')).toBeVisible();

  await actions.getByLabel('Category', { exact: true }).selectOption({ label: 'Other' });
  await actions.getByRole('button', { name: 'Set category' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect(page.getByRole('row', { name: /Alpha.*Other/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Beta.*Other/ })).toBeVisible();
});

test('selected transactions get a note, lose it and are excluded from statistics and included again', async ({
  page,
}) => {
  const ids = await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ]);
  const client = api(page);
  const accounts = await client.get<{ id: string }[]>('/api/accounts');
  const toAccountId = await createAccount(client, 'Savings', '0');
  await client.send('POST', '/api/transfers', {
    fromAccountId: accounts[0]!.id,
    toAccountId,
    fromAmount: '30',
    toAmount: '30',
    time: at(),
    note: 'Rainy day',
  });
  type Row = { id: string; note: string | null; excludeFromStats: boolean };
  const rows = async () => (await client.get<{ items: Row[] }>('/api/transactions')).items;
  const byId = async (id: string) => (await rows()).find((t) => t.id === id)!;

  await openTransactions(page);
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  // A transfer leg offers no checkbox, so bulk actions never reach it.
  await expect(page.getByRole('row', { name: /Rainy day/ })).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: /Select transaction Rainy day/ })).toHaveCount(0);

  const actions = page.getByRole('group', { name: 'Actions for selected transactions' });
  const selectAll = page.getByRole('checkbox', { name: 'Select all transactions on this page' });

  await page.getByRole('checkbox', { name: 'Select transaction Alpha' }).check();
  await page.getByRole('checkbox', { name: 'Select transaction Beta' }).check();
  await actions.getByLabel('Note', { exact: true }).fill('Holiday');
  await actions.getByRole('button', { name: 'Set note' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect(page.getByRole('row', { name: /Holiday/ })).toHaveCount(2);

  await selectAll.check();
  await actions.getByRole('button', { name: 'Clear note' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect(page.getByRole('row', { name: /Holiday/ })).toHaveCount(0);
  expect((await byId(ids.Alpha!)).note).toBeNull();

  await selectAll.check();
  await actions.getByRole('button', { name: 'Exclude from statistics' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect.poll(async () => (await byId(ids.Alpha!)).excludeFromStats).toBe(true);
  expect((await byId(ids.Beta!)).excludeFromStats).toBe(true);

  await selectAll.check();
  await actions.getByRole('button', { name: 'Include in statistics' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect.poll(async () => (await byId(ids.Alpha!)).excludeFromStats).toBe(false);

  // The transfer legs were never touched.
  const legs = (await rows()).filter((t) => t.note === 'Rainy day');
  expect(legs).toHaveLength(2);
  expect(legs.every((t) => !t.excludeFromStats)).toBe(true);
});

test('a bulk result is announced once the list shows it, so rows ticked next stay ticked', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ]);
  await openTransactions(page);
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();

  const actions = page.getByRole('group', { name: 'Actions for selected transactions' });
  const selectAll = page.getByRole('checkbox', { name: 'Select all transactions on this page' });
  const excluded = page.getByRole('row', { name: /Excluded from statistics/ });

  // A slow reload of the page data, which arrives after the update itself.
  await page.route('**/_serverFn/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fallback();
  });
  await selectAll.check();
  await actions.getByRole('button', { name: 'Exclude from statistics' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  // Read once, without retrying: when the result is announced the rows already show it.
  expect.soft(await excluded.count()).toBe(2);

  // Rows ticked after the announcement stay ticked: no reload lands later and clears them.
  await selectAll.check();
  await expect(excluded).toHaveCount(2);
  await expect(actions.getByText('2 selected')).toBeVisible();
});

test('selected transactions are moved to the trash together', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ]);
  await openTransactions(page);
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Select all transactions on this page' }).check();
  await page.getByRole('button', { name: 'Trash selected' }).click();
  await expect(page.getByText('No transactions yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Beta/ })).toBeVisible();
});

test('selected trashed transactions are restored or deleted permanently', async ({ page }) => {
  const ids = await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ]);
  await api(page).send('POST', '/api/transactions/bulk-trash', { ids: Object.values(ids) });
  await openTransactions(page, '?trashed=true');
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Select transaction Alpha' }).check();
  await page.getByRole('button', { name: 'Restore selected' }).click();
  await expect(page.getByRole('row', { name: /Alpha/ })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Select transaction Beta' }).check();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  // Alpha (10) is back on the balance; Beta (20) is gone for good.
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s90\.00/ })).toBeVisible();
});

test('a minimum value filter narrows the list and survives a reload', async ({ page }) => {
  await seed(page, [
    ['5', 'Coffee'],
    ['50', 'Shoes'],
  ]);
  await openTransactions(page);
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  const filters = await openFilters(page);
  await filters.getByLabel('Minimum value').fill('10');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/minAmount=/);
  await expect(page.getByRole('row', { name: /Shoes/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await page.reload();
  // A click before hydration is lost, so wait for the handlers first.
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await expect(page.getByRole('button', { name: 'Remove filter: At least 10' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);
});

test('filters from the URL fill the dialog and are reset there', async ({ page }) => {
  await seed(page, [
    ['5', 'Coffee'],
    ['50', 'Shoes'],
  ]);
  await openTransactions(page, '?minAmount=10');
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  const filters = await openFilters(page);
  await expect(filters.getByLabel('Minimum value')).toHaveValue('10');
  await filters.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
});

test('a note search narrows the list and shows as a removable filter', async ({ page }) => {
  await seed(page, [
    ['5', 'Coffee'],
    ['50', 'Shoes'],
  ]);
  await openTransactions(page);
  await expect(page.getByRole('row', { name: /Shoes/ })).toBeVisible();

  const filters = await openFilters(page);
  await filters.getByLabel('Search notes').fill('coff');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Shoes/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove filter: Note contains “coff”' })).toBeVisible();
});
