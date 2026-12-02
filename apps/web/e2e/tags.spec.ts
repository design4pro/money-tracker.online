import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, signUp, submitTransaction } from './helpers';

test('tags are created, put on transactions, filtered by and deleted without losing the transactions', async ({
  page,
}) => {
  await signUp(page);
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Tags');
  await page.getByLabel('Name', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByRole('row', { name: /Trip.*0/ })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('12');
  await dialog.getByLabel('Note', { exact: true }).fill('Train');
  await dialog.getByRole('checkbox', { name: 'Trip' }).check();
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Train.*Trip/ })).toBeVisible();

  await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('3');
  await dialog.getByLabel('Note', { exact: true }).fill('Coffee');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  const filters = page.getByRole('search', { name: 'Filter transactions' });
  await filters.getByLabel('Filter by tag').selectOption({ label: 'Trip' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Train/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await navigateTo(page, 'Tags');
  await expect(page.getByRole('row', { name: /Trip.*1/ })).toBeVisible();
  await page.getByRole('button', { name: 'Delete tag Trip' }).click();
  await page.getByRole('button', { name: 'Confirm delete tag Trip' }).click();
  await expect(page.getByText('No tags yet.')).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Train/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
});
