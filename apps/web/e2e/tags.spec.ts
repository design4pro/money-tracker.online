import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, openFilters, signUp } from './helpers';

test('tags are created, put on transactions, filtered by and deleted without losing the transactions', async ({
  page,
}) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');

  await navigateTo(page, 'Tags');
  await page.getByLabel('Name', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByRole('row', { name: /Trip.*0/ })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Trip');
  await page.getByRole('button', { name: 'Add tag' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '12', note: 'Train', tags: ['Trip'] });
  await expect(page.getByRole('row', { name: /Train.*Trip/ })).toBeVisible();

  await addTransaction(page, { amount: '3', note: 'Coffee' });
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  const filters = await openFilters(page);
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
