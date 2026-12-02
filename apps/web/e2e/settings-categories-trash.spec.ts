import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

test('the base currency is saved and survives a reload', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await expect(page.getByRole('heading', { name: 'Base currency' })).toBeVisible();
  await page.getByLabel('Currency').selectOption({ label: 'PLN - Polish Zloty' });
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await page.reload();
  await expect(page.getByLabel('Currency')).toHaveValue('PLN');
});

test('categories can be added, picked in a transaction and archived', async ({ page }) => {
  await signUp(page);

  await navigateTo(page, 'Categories');
  await page.getByLabel('Name').fill('Food');
  await page.getByRole('button', { name: 'Add category' }).click();
  await expect(page.getByRole('row', { name: /Food.*Active/ })).toBeVisible();

  await navigateTo(page, 'Accounts');
  await page.getByLabel('Name').fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByLabel('Amount').fill('9');
  await page.getByLabel('Category').selectOption({ label: 'Food' });
  await page.getByLabel('Note').fill('Lunch');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.getByRole('row', { name: /Food.*Lunch/ })).toBeVisible();

  await navigateTo(page, 'Categories');
  await page.getByRole('button', { name: 'Archive category Food' }).click();
  await expect(page.getByRole('row', { name: /Food.*Archived/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByLabel('Category').getByRole('option', { name: 'Food' })).toHaveCount(0);
  // The transaction keeps its category name in the list.
  await expect(page.getByRole('row', { name: /Food.*Lunch/ })).toBeVisible();
});

test('a trashed transaction leaves the list and the balance, and comes back on restore', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Name').fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet.*\$100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByLabel('Amount').fill('40');
  await page.getByLabel('Note').fill('Gadget');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.getByRole('row', { name: /Gadget.*-\$40\.00/ })).toBeVisible();

  await page.getByRole('button', { name: 'Trash transaction Gadget' }).click();
  await expect(page.getByText('No transactions yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page).toHaveURL(/trashed=true/);
  await expect(page.getByRole('heading', { name: 'Trash' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gadget/ })).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByRole('link', { name: 'Show trash' }).click();
  await page.getByRole('button', { name: 'Restore transaction Gadget' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$60\.00/ })).toBeVisible();
});
