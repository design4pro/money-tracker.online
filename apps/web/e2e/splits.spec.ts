import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, openFilters, signUp } from './helpers';

test('a transaction is split between categories, shown in the list and the split removed again', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');

  await navigateTo(page, 'Categories');
  for (const name of ['Food', 'Home']) {
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Add category' }).click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');
  }

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '50', note: 'Shopping' });
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();

  await page.getByRole('button', { name: 'Edit transaction Shopping' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await edit.getByLabel('Amount of part 1').fill('30');
  await edit.getByLabel('Category of part 1').selectOption({ label: 'Food' });
  await expect(edit.getByRole('status')).toContainText('Left to assign');
  await expect(edit.getByRole('button', { name: 'Save split' })).toBeDisabled();
  await edit.getByLabel('Amount of part 2').fill('20');
  await edit.getByLabel('Category of part 2').selectOption({ label: 'Home' });
  await expect(edit.getByRole('status')).toContainText('The parts add up to the amount.');
  await edit.getByRole('button', { name: 'Save split' }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole('row', { name: /Shopping.*Split: Food, Home/ })).toBeVisible();

  // The category filter finds the transaction through its parts.
  const filters = await openFilters(page);
  await filters.getByLabel('Filter by category').selectOption({ label: 'Home' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();

  await page.getByRole('button', { name: 'Edit transaction Shopping' }).click();
  await expect(edit.getByLabel('Amount', { exact: true })).toHaveAttribute('readonly', '');
  await edit.getByRole('button', { name: 'Remove split' }).click();
  await expect(edit).toBeHidden();
  // Without parts the transaction has no category, so the "Home" filter no longer finds it.
  await expect(page.getByText('No transactions match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove filter: Category: Home' }).click();
  await expect(page.getByRole('row', { name: /Shopping/ })).toBeVisible();
  await expect(page.getByText('Split: Food, Home')).toHaveCount(0);
});
