import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi, type Api } from './api';
import { addTransaction, gotoHydrated, navigateTo, openNewTransaction, rowAction } from './helpers';

async function openCategories(page: Page): Promise<void> {
  await gotoHydrated(page, '/settings/categories');
  await expect(page.getByRole('heading', { level: 1, name: 'Categories' })).toBeVisible();
}

/** Adds Electronics with its subcategory Phones through the API and returns their ids. */
async function seedElectronics(client: Api, parent = 'Electronics') {
  const color = '#0891b2';
  const electronics = (await client.send('POST', '/api/categories', { name: parent, color })).id;
  const phones = (await client.send('POST', '/api/categories', { name: 'Phones', color, parentId: electronics })).id;
  return { electronics, phones };
}

test('the base currency is saved and survives a reload', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/settings');
  await expect(page.getByRole('heading', { name: 'Base currency' })).toBeVisible();
  const form = page.getByRole('form', { name: 'Base currency' });
  await form.getByLabel('Currency').selectOption({ label: 'PLN - Polish Zloty' });
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form.getByRole('status')).toHaveText('Saved.');

  await page.reload();
  await expect(page.getByRole('form', { name: 'Base currency' }).getByLabel('Currency')).toHaveValue('PLN');
});

test('a new user has the starter categories, and categories are added and nested', async ({ page }) => {
  await signUpByApi(page);

  // A new user starts with the starter set, including a subcategory.
  await openCategories(page);
  await expect(page.getByRole('row', { name: /Groceries \(subcategory of Food & drinks\)/ })).toBeVisible();

  await page.getByLabel('Name').fill('Gadgets');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('row', { name: /^Gadgets.*Active/ })).toBeVisible();
  // The form empties for the next category.
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');

  await page.getByLabel('Name').fill('Phones');
  await page.getByLabel('Parent category').selectOption({ label: 'Gadgets' });
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('row', { name: /Phones \(subcategory of Gadgets\)/ })).toBeVisible();
});

test('a category is renamed, and the parent list never offers the category itself or its subcategories', async ({
  page,
}) => {
  await signUpByApi(page);
  await seedElectronics(api(page), 'Gadgets');
  await openCategories(page);

  await page.getByRole('button', { name: 'Edit category Gadgets' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await expect(page.getByLabel('Parent category').getByRole('option', { name: 'Gadgets / Phones' })).toHaveCount(0);
  await page.getByLabel('Name').fill('Electronics');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('row', { name: /^Electronics.*Active/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Phones \(subcategory of Electronics\)/ })).toBeVisible();
});

test('a subcategory is picked in a transaction', async ({ page }) => {
  await signUpByApi(page);
  await seedElectronics(api(page));
  await createAccount(api(page), 'Wallet', '100');
  await gotoHydrated(page, '/transactions');

  await addTransaction(page, { amount: '9', category: 'Electronics / Phones', note: 'Charger' });
  await expect(page.getByRole('row', { name: /Charger.*Electronics \/ Phones/ })).toBeVisible();
});

test('a parent with subcategories cannot be deleted, and a deleted subcategory moves its transactions', async ({
  page,
}) => {
  await signUpByApi(page);
  const client = api(page);
  const { phones } = await seedElectronics(client);
  const accountId = await createAccount(client, 'Wallet', '100');
  await createTransaction(client, { accountId, amount: '9', note: 'Charger', categoryId: phones });
  await openCategories(page);

  // A parent with subcategories cannot be deleted; the subcategory asks where its transactions go.
  await rowAction(page, 'category Electronics', 'Delete');
  await expect(page.getByText(/has subcategories/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await rowAction(page, 'category Phones', 'Delete');
  await page.getByLabel('Move 1 transaction to').selectOption({ label: 'Other' });
  await page.getByRole('button', { name: 'Delete category', exact: true }).click();
  await expect(page.getByRole('row', { name: /Phones/ })).toHaveCount(0);

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Charger.*Other/ })).toBeVisible();
});

test('an archived category is hidden from the transaction form', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  // Without subcategories, so no "Electronics / …" option is left in the form either.
  const { id: electronics } = await client.send('POST', '/api/categories', { name: 'Electronics', color: '#0891b2' });
  const accountId = await createAccount(client, 'Wallet', '100');
  await createTransaction(client, { accountId, amount: '9', note: 'Charger', categoryId: electronics });
  await openCategories(page);

  // Archiving a used category keeps its name on the transaction but hides it from the form.
  await rowAction(page, 'category Electronics', 'Archive');
  await expect(page.getByRole('row', { name: /^Electronics.*Archived/ })).toBeVisible();
  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Charger.*Electronics/ })).toBeVisible();
  const form = await openNewTransaction(page);
  await expect(form.getByLabel('Category', { exact: true }).getByRole('option', { name: 'Electronics' })).toHaveCount(
    0,
  );
});

/** Signs up with Wallet (100) and a 40 expense "Gadget" through the API; returns the client and the expense id. */
async function seedGadget(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '100');
  const id = await createTransaction(client, { accountId, amount: '40', note: 'Gadget' });
  return { client, id };
}

test('a trashed transaction leaves the list and the balance', async ({ page }) => {
  await seedGadget(page);
  await gotoHydrated(page, '/transactions');
  await expect(page.getByRole('row', { name: /Gadget.*−USD\s40\.00/ })).toBeVisible();

  await rowAction(page, 'transaction Gadget', 'Move to trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page).toHaveURL(/trashed=true/);
  await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gadget/ })).toBeVisible();

  // The header button works in the trash too: the dialog opens over the page, which stays on the trash.
  const fromTrash = await openNewTransaction(page);
  await expect(page).toHaveURL(/trashed=true/);
  await page.keyboard.press('Escape');
  await expect(fromTrash).toBeHidden();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s100\.00/ })).toBeVisible();
});

test('a trashed transaction comes back to the list and the balance on restore', async ({ page }) => {
  const { client, id } = await seedGadget(page);
  await client.send('POST', `/api/transactions/${id}/trash`);
  await gotoHydrated(page, '/transactions');

  await page.getByRole('link', { name: 'Show trash' }).click();
  await page.getByRole('button', { name: 'Restore transaction Gadget' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s60\.00/ })).toBeVisible();
});
