import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi } from './api';
import { addTransaction, gotoHydrated, navigateTo, openFilters, rowAction } from './helpers';

/** Signs up with Wallet, the payee Corner Shop and a "Coffee" expense through the API. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '100');
  const { id: payeeId } = await client.send('POST', '/api/payees', { name: 'Corner Shop' });
  await createTransaction(client, { accountId, amount: '3', note: 'Coffee' });
  return { client, accountId, payeeId };
}

test('a payee is added with aliases, and a second one with the same name is refused', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/settings/payees');
  await page.getByLabel('Name', { exact: true }).fill('Corner Shop');
  await page.getByLabel('Aliases').fill('SHOP 123, CORNER SHP');
  await page.getByRole('button', { name: 'Add payee' }).click();
  await expect(page.getByRole('row', { name: /Corner Shop.*CORNER SHP, SHOP 123.*0/ })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Corner Shop');
  await page.getByRole('button', { name: 'Add payee' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');
});

test('a payee is put on a transaction through the form and filtered by', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  await addTransaction(page, { amount: '12', note: 'Bread', payee: 'Corner Shop' });
  await expect(page.getByRole('row', { name: /Corner Shop.*Bread/ })).toBeVisible();

  const filters = await openFilters(page);
  await filters.getByLabel('Filter by payee').selectOption({ label: 'Corner Shop' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Bread/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);
});

test('a payee is deleted without losing its transactions', async ({ page }) => {
  const { client, accountId, payeeId } = await seed(page);
  const bread = await createTransaction(client, { accountId, amount: '12', note: 'Bread' });
  await client.send('PUT', `/api/transactions/${bread}/payee`, { payeeId });
  await gotoHydrated(page, '/settings/payees');

  await expect(page.getByRole('row', { name: /Corner Shop.*1/ })).toBeVisible();
  await rowAction(page, 'payee Corner Shop', 'Delete');
  await page
    .getByRole('dialog', { name: 'Delete payee Corner Shop?' })
    .getByRole('button', { name: 'Delete payee' })
    .click();
  await expect(page.getByText('No payees yet.')).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Bread/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
});
