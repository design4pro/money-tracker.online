import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, signUp, submitTransaction } from './helpers';

test('the dashboard summarises the month, ranks spending by category and moves between months', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await navigateTo(page, 'Accounts');
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('1000');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('40');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Food & drinks' });
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Food & drinks/ })).toBeVisible();
  await openNewTransaction(page);
  await dialog.getByLabel('Type', { exact: true }).selectOption('income');
  await dialog.getByLabel('Amount').fill('300');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /\+\$300\.00/ })).toBeVisible();

  await navigateTo(page, 'Dashboard');
  await expect(page.getByRole('group', { name: 'Net worth' })).toContainText('$1,260.00');
  await expect(page.getByRole('group', { name: 'Income' })).toContainText('$300.00');
  await expect(page.getByRole('group', { name: 'Expenses' })).toContainText('$40.00');
  await expect(page.getByRole('group', { name: 'Net result' })).toContainText('$260.00');
  await expect(page.getByRole('table', { name: 'Spending by category' })).toContainText('Food & drinks');
  await expect(page.getByRole('list', { name: 'Spending structure' })).toContainText('100%');
  await expect(page.getByLabel('Income and expenses by month chart')).toBeVisible();
  await expect(page.getByLabel('Spending structure chart')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Recent transactions' }).or(page.getByText('Recent transactions')),
  ).toBeVisible();
  await expect(page.getByRole('table', { name: 'Income and expenses by month' }).getByRole('row')).toHaveCount(7);

  // The previous month has no activity but keeps the net worth, which is a balance rather than a flow.
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page.getByText('No spending this month.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Income' })).toContainText('$0.00');
  await expect(page.getByRole('group', { name: 'Net worth' })).toContainText('$1,260.00');
});
