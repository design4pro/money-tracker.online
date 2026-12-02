import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, openFilters, rowAction, signUp } from './helpers';

test('payees get aliases, are put on transactions, filtered by and deleted without losing the transactions', async ({
  page,
}) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');

  await navigateTo(page, 'Payees');
  await page.getByLabel('Name', { exact: true }).fill('Corner Shop');
  await page.getByLabel('Aliases').fill('SHOP 123, CORNER SHP');
  await page.getByRole('button', { name: 'Add payee' }).click();
  await expect(page.getByRole('row', { name: /Corner Shop.*CORNER SHP, SHOP 123.*0/ })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Corner Shop');
  await page.getByRole('button', { name: 'Add payee' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '12', note: 'Bread', payee: 'Corner Shop' });
  await expect(page.getByRole('row', { name: /Bread.*Corner Shop/ })).toBeVisible();

  await addTransaction(page, { amount: '3', note: 'Coffee' });
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  const filters = await openFilters(page);
  await filters.getByLabel('Filter by payee').selectOption({ label: 'Corner Shop' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Bread/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await navigateTo(page, 'Payees');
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
