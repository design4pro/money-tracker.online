import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, signUp, submitTransaction } from './helpers';

test('selected transactions are categorised, trashed, restored and deleted permanently', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Name').fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  for (const [amount, note] of [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ] as const) {
    const dialog = await openNewTransaction(page);
    await dialog.getByLabel('Amount').fill(amount);
    await dialog.getByLabel('Note', { exact: true }).fill(note);
    await submitTransaction(dialog);
    await expect(page.getByRole('row', { name: new RegExp(note) })).toBeVisible();
  }

  await page.getByRole('checkbox', { name: 'Select all transactions on this page' }).check();
  const actions = page.getByRole('group', { name: 'Actions for selected transactions' });
  await expect(actions.getByText('2 selected')).toBeVisible();

  await actions.getByLabel('Category', { exact: true }).selectOption({ label: 'Other' });
  await actions.getByRole('button', { name: 'Set category' }).click();
  await expect(actions.getByRole('status')).toHaveText('2 changed.');
  await expect(page.getByRole('row', { name: /Other.*Alpha/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Other.*Beta/ })).toBeVisible();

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
  await expect(page.getByRole('row', { name: /Wallet.*\$90\.00/ })).toBeVisible();
});

test('filters narrow the list, survive a reload and can be reset', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Name').fill('Wallet');
  await page.getByLabel('Opening balance').fill('100');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  for (const [amount, note] of [
    ['5', 'Coffee'],
    ['50', 'Shoes'],
  ] as const) {
    const dialog = await openNewTransaction(page);
    await dialog.getByLabel('Amount').fill(amount);
    await dialog.getByLabel('Note', { exact: true }).fill(note);
    await submitTransaction(dialog);
    await expect(page.getByRole('row', { name: new RegExp(note) })).toBeVisible();
  }

  const filters = page.getByRole('search', { name: 'Filter transactions' });
  await filters.getByLabel('Minimum value').fill('10');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/minAmount=/);
  await expect(page.getByRole('row', { name: /Shoes/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await page.reload();
  // A click before hydration is lost, so wait for the handlers first.
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await expect(filters.getByLabel('Minimum value')).toHaveValue('10');
  await expect(page.getByRole('row', { name: /Coffee/ })).toHaveCount(0);

  await filters.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
  await filters.getByLabel('Search notes').fill('coff');
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByRole('row', { name: /Shoes/ })).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Coffee/ })).toBeVisible();
});
