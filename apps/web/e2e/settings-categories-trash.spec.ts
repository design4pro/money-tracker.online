import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, rowAction, signUp, submitTransaction } from './helpers';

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
  await page.getByLabel('Name').fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('9');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Electronics / Phones' });
  await dialog.getByLabel('Note', { exact: true }).fill('Charger');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Electronics \/ Phones.*Charger/ })).toBeVisible();

  // A parent with subcategories cannot be deleted; the subcategory asks where its transactions go.
  await navigateTo(page, 'Categories');
  await page.getByRole('button', { name: 'Delete category Electronics' }).click();
  await expect(page.getByText(/has subcategories/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Delete category Phones' }).click();
  await page.getByLabel('Move 1 transaction to').selectOption({ label: 'Other' });
  await page.getByRole('button', { name: 'Delete category', exact: true }).click();
  await expect(page.getByRole('row', { name: /Phones/ })).toHaveCount(0);

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Other.*Charger/ })).toBeVisible();

  // Archiving a used category keeps its name on the transaction but hides it from the form.
  await navigateTo(page, 'Categories');
  await page.getByRole('button', { name: 'Archive category Electronics' }).click();
  await expect(page.getByRole('row', { name: /^Electronics.*Archived/ })).toBeVisible();
  await navigateTo(page, 'Transactions');
  await expect(page.getByLabel('Category', { exact: true }).getByRole('option', { name: 'Electronics' })).toHaveCount(
    0,
  );
});

test('a trashed transaction leaves the list and the balance, and comes back on restore', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Name').fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet.*\$100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('40');
  await dialog.getByLabel('Note', { exact: true }).fill('Gadget');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Gadget.*-\$40\.00/ })).toBeVisible();

  await rowAction(page, 'transaction Gadget', 'Trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page).toHaveURL(/trashed=true/);
  await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gadget/ })).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByRole('link', { name: 'Show trash' }).click();
  await rowAction(page, 'transaction Gadget', 'Restore');
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$60\.00/ })).toBeVisible();
});
