import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, openNewTransaction, rowAction, signUp } from './helpers';

test('the base currency is saved and survives a reload', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Base currency' })).toBeVisible();
  await page.getByLabel('Currency').selectOption({ label: 'PLN - Polish Zloty' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await page.reload();
  await expect(page.getByLabel('Currency')).toHaveValue('PLN');
});

test('categories are nested, edited, picked in a transaction, archived and deleted with their transactions moved', async ({
  page,
}) => {
  await signUp(page);

  // A new user starts with the starter set, including a subcategory.
  await navigateTo(page, 'Categories');
  await expect(page.getByRole('row', { name: /Groceries \(subcategory of Food & drinks\)/ })).toBeVisible();

  await page.getByLabel('Name').fill('Gadgets');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('row', { name: /^Gadgets.*Active/ })).toBeVisible();

  await page.getByLabel('Name').fill('Phones');
  await page.getByLabel('Parent category').selectOption({ label: 'Gadgets' });
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('row', { name: /Phones \(subcategory of Gadgets\)/ })).toBeVisible();

  // Editing: rename, and the parent list never offers the category itself or its subcategories.
  await page.getByRole('button', { name: 'Edit category Gadgets' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await expect(page.getByLabel('Parent category').getByRole('option', { name: 'Gadgets / Phones' })).toHaveCount(0);
  await page.getByLabel('Name').fill('Electronics');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('row', { name: /^Electronics.*Active/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Phones \(subcategory of Electronics\)/ })).toBeVisible();

  await navigateTo(page, 'Accounts');
  await addAccount(page, 'Wallet', '100');

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '9', category: 'Electronics / Phones', note: 'Charger' });
  await expect(page.getByRole('row', { name: /Charger.*Electronics \/ Phones/ })).toBeVisible();

  // A parent with subcategories cannot be deleted; the subcategory asks where its transactions go.
  await navigateTo(page, 'Categories');
  await rowAction(page, 'category Electronics', 'Delete');
  await expect(page.getByText(/has subcategories/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await rowAction(page, 'category Phones', 'Delete');
  await page.getByLabel('Move 1 transaction to').selectOption({ label: 'Other' });
  await page.getByRole('button', { name: 'Delete category', exact: true }).click();
  await expect(page.getByRole('row', { name: /Phones/ })).toHaveCount(0);

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Charger.*Other/ })).toBeVisible();

  // Archiving a used category keeps its name on the transaction but hides it from the form.
  await navigateTo(page, 'Categories');
  await rowAction(page, 'category Electronics', 'Archive');
  await expect(page.getByRole('row', { name: /^Electronics.*Archived/ })).toBeVisible();
  await navigateTo(page, 'Transactions');
  const form = await openNewTransaction(page);
  await expect(form.getByLabel('Category', { exact: true }).getByRole('option', { name: 'Electronics' })).toHaveCount(
    0,
  );
});

test('a trashed transaction leaves the list and the balance, and comes back on restore', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '40', note: 'Gadget' });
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

  await navigateTo(page, 'Transactions');
  await page.getByRole('link', { name: 'Show trash' }).click();
  await page.getByRole('button', { name: 'Restore transaction Gadget' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s60\.00/ })).toBeVisible();
});
