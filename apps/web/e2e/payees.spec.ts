import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, signUp, submitTransaction } from './helpers';

test('payees get aliases, are put on transactions, filtered by and deleted without losing the transactions', async ({
  page,
}) => {
  await signUp(page);
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Payees');
  await page.getByLabel('Name', { exact: true }).fill('Corner Shop');
  await page.getByLabel('Aliases').fill('SHOP 123, CORNER SHP');
  await page.getByRole('button', { name: 'Add payee' }).click();
  await expect(page.getByRole('row', { name: /Corner Shop.*CORNER SHP, SHOP 123.*0/ })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Corner Shop');
  await page.getByRole('button', { name: 'Add payee' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('12');
  await dialog.getByLabel('Note', { exact: true }).fill('Bread');
  await dialog.getByLabel('Payee', { exact: true }).selectOption({ label: 'Corner Shop' });
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Bread.*Corner Shop/ })).toBeVisible();

  await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('3');
  await dialog.getByLabel('Note', { exact: true }).fill('Coffee');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  const filters = page.getByRole('search', { name: 'Filter transactions' });
  await filters.getByLabel('Filter by payee').selectOption({ label: 'Corner Shop' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Bread/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await navigateTo(page, 'Payees');
  await expect(page.getByRole('row', { name: /Corner Shop.*1/ })).toBeVisible();
  await page.getByRole('button', { name: 'Delete payee Corner Shop' }).click();
  await page.getByRole('button', { name: 'Confirm delete payee Corner Shop' }).click();
  await expect(page.getByText('No payees yet.')).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Bread/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
});
