import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi } from './api';
import { addTransaction, gotoHydrated, navigateTo, openFilters } from './helpers';

/** Signs up with Wallet, the tag Trip and a "Coffee" expense through the API. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '100');
  const { id: tagId } = await client.send('POST', '/api/tags', { name: 'Trip' });
  await createTransaction(client, { accountId, amount: '3', note: 'Coffee' });
  return { client, accountId, tagId };
}

test('a tag is added, and a second one with the same name is refused', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/settings/tags');
  await page.getByLabel('Name', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByRole('row', { name: /Trip.*0/ })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');
});

test('a tag is put on a transaction through the form and filtered by', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  await addTransaction(page, { amount: '12', note: 'Train', tags: ['Trip'] });
  await expect(page.getByRole('row', { name: /Train.*Trip/ })).toBeVisible();

  const filters = await openFilters(page);
  await filters.getByLabel('Filter by tag').selectOption({ label: 'Trip' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Train/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);
});

test('a tag is deleted without losing its transactions', async ({ page }) => {
  const { client, accountId, tagId } = await seed(page);
  const train = await createTransaction(client, { accountId, amount: '12', note: 'Train' });
  await client.send('PUT', `/api/transactions/${train}/tags`, { tagIds: [tagId] });
  await gotoHydrated(page, '/settings/tags');

  await expect(page.getByRole('row', { name: /Trip.*1/ })).toBeVisible();
  await page.getByRole('button', { name: 'Delete tag Trip' }).click();
  await page.getByRole('button', { name: 'Confirm delete tag Trip' }).click();
  await expect(page.getByText('No tags yet.')).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Train/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
});
