import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi } from './api';
import { addTransaction, gotoHydrated, navigateTo, openFilters, trackTransactionWrites } from './helpers';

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

test('the form saves a transaction with its payee and tags in one request, for create and for edit', async ({
  page,
}) => {
  const { client } = await seed(page);
  await client.send('POST', '/api/payees', { name: 'Corner Shop' });
  await client.send('POST', '/api/tags', { name: 'Work' });
  await gotoHydrated(page, '/transactions');
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  const writes = trackTransactionWrites(page);
  await addTransaction(page, { amount: '12', note: 'Train', payee: 'Corner Shop', tags: ['Trip'] });
  await expect(page.getByRole('row', { name: /Train.*Corner Shop.*Trip/ })).toBeVisible();
  expect(writes).toEqual(['POST /api/transactions']);

  writes.length = 0;
  await page.getByRole('button', { name: 'Edit transaction Train' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await edit.getByLabel('Amount', { exact: true }).fill('15');
  await edit.getByRole('checkbox', { name: 'Work', exact: true }).check();
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatch(/^PATCH \/api\/transactions\/\w+$/);

  await page.reload();
  await expect(page.getByRole('row', { name: /Train.*Corner Shop.*(Trip.*Work|Work.*Trip)/ })).toBeVisible();
});
