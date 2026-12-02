import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, signUp } from './helpers';

test('the dashboard summarises the month, ranks spending by category and moves between months', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await navigateTo(page, 'Accounts');
  await addAccount(page, 'Wallet', '1000');

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '40', category: 'Food & drinks' });
  await expect(page.getByRole('row', { name: /Food & drinks/ })).toBeVisible();
  await addTransaction(page, { type: 'Income', amount: '300' });
  await expect(page.getByRole('row', { name: /\+USD\s300\.00/ })).toBeVisible();

  await navigateTo(page, 'Dashboard');
  await expect(page.getByRole('group', { name: 'Net worth' })).toContainText('USD 1,260.00');
  await expect(page.getByRole('group', { name: 'Income' })).toContainText('USD 300.00');
  await expect(page.getByRole('group', { name: 'Expenses' })).toContainText('USD 40.00');
  await expect(page.getByRole('group', { name: 'Net result' })).toContainText('+USD 260.00');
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
  await expect(page.getByRole('group', { name: 'Income' })).toContainText('USD 0.00');
  await expect(page.getByRole('group', { name: 'Net worth' })).toContainText('USD 1,260.00');
});
