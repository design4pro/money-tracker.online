import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, openFilters, signUp } from './helpers';

test('selected transactions are categorised, trashed, restored and deleted permanently', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');

  await navigateTo(page, 'Transactions');
  for (const [amount, note] of [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ] as const) {
    await addTransaction(page, { amount, note });
    await expect(page.getByRole('row', { name: new RegExp(note) })).toBeVisible();
  }

  await page.getByRole('checkbox', { name: 'Select all transactions on this page' }).check();
  const actions = page.getByRole('group', { name: 'Actions for selected transactions' });
  await expect(actions.getByText('2 selected')).toBeVisible();

  await actions.getByLabel('Category', { exact: true }).selectOption({ label: 'Other' });
  await actions.getByRole('button', { name: 'Set category' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect(page.getByRole('row', { name: /Alpha.*Other/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Beta.*Other/ })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Select all transactions on this page' }).check();
  await page.getByRole('button', { name: 'Trash selected' }).click();
  await expect(page.getByText('No transactions yet.')).toBeVisible();

  await page.getByRole('link', { name: 'Show trash' }).click();
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select transaction Alpha' }).check();
  await page.getByRole('button', { name: 'Restore selected' }).click();
  await expect(page.getByRole('row', { name: /Alpha/ })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Select transaction Beta' }).check();
  await page.getByRole('button', { name: 'Delete permanently' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s90\.00/ })).toBeVisible();
});

test('filters narrow the list, survive a reload and can be reset', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');

  await navigateTo(page, 'Transactions');
  for (const [amount, note] of [
    ['5', 'Coffee'],
    ['50', 'Shoes'],
  ] as const) {
    await addTransaction(page, { amount, note });
    await expect(page.getByRole('row', { name: new RegExp(note) })).toBeVisible();
  }

  let filters = await openFilters(page);
  await filters.getByLabel('Minimum value').fill('10');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/minAmount=/);
  await expect(page.getByRole('row', { name: /Shoes/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await page.reload();
  // A click before hydration is lost, so wait for the handlers first.
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await expect(page.getByRole('button', { name: 'Remove filter: At least 10' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  filters = await openFilters(page);
  await expect(filters.getByLabel('Minimum value')).toHaveValue('10');
  await filters.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();

  filters = await openFilters(page);
  await filters.getByLabel('Search notes').fill('coff');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Shoes/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove filter: Note contains “coff”' })).toBeVisible();
});
