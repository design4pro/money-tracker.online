import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, rowAction, signUp, submitTransaction } from './helpers';

test('a transaction is split between categories, shown in the list and the split removed again', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Categories');
  for (const name of ['Food', 'Home']) {
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');
  }

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('50');
  await dialog.getByLabel('Note', { exact: true }).fill('Shopping');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();

  await rowAction(page, 'transaction Shopping', 'Edit');
  await page.getByLabel('Amount of part 1').fill('30');
  await page.getByLabel('Category of part 1').selectOption({ label: 'Food' });
  await expect(page.getByRole('status')).toContainText('Left to assign');
  await expect(page.getByRole('button', { name: 'Save split' })).toBeDisabled();
  await page.getByLabel('Amount of part 2').fill('20');
  await page.getByLabel('Category of part 2').selectOption({ label: 'Home' });
  await expect(page.getByRole('status')).toContainText('The parts add up to the amount.');
  await page.getByRole('button', { name: 'Save split' }).click();
  await expect(page.getByRole('row', { name: /Shopping.*Split: Food, Home/ })).toBeVisible();

  // The category filter finds the transaction through its parts.
  const filters = page.getByRole('search', { name: 'Filter transactions' });
  await filters.getByLabel('Filter by category').selectOption({ label: 'Home' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();

  await rowAction(page, 'transaction Shopping', 'Edit');
  await expect(page.getByLabel('Amount', { exact: true })).toHaveAttribute('readonly', '');
  await page.getByRole('button', { name: 'Remove split' }).click();
  // Without parts the transaction has no category, so the "Home" filter no longer finds it.
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();
  await expect(page.getByText('Split: Food, Home')).toHaveCount(0);
});
