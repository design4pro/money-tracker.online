import { expect, test } from '@playwright/test';

import { addAccount, addTransaction, navigateTo, openDialog, rowAction, signUp } from './helpers';

test('a budget line gets an amount, counts the spending of its categories and can be removed', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await navigateTo(page, 'Accounts');
  await addAccount(page, 'Wallet', '500');

  await navigateTo(page, 'Transactions');
  await addTransaction(page, { amount: '30', category: 'Food & drinks' });
  await expect(page.getByRole('row', { name: /Food & drinks/ })).toBeVisible();

  await navigateTo(page, 'Budget');
  await expect(page.getByText('No budget lines yet.')).toBeVisible();
  const line = await openDialog(page, page.getByRole('button', { name: 'Add line' }), 'Add budget line');
  await line.getByLabel('Line name').fill('Food');
  await line.getByRole('checkbox', { name: 'Food & drinks', exact: true }).check();
  await line.getByRole('button', { name: 'Add line' }).click();
  await expect(line).toBeHidden();
  const row = page.getByRole('row', { name: /^Food/ });
  await expect(row).toContainText('USD 30.00');

  await page.getByLabel('Assigned for Food').fill('20');
  await page.getByRole('button', { name: 'Set Food' }).click();
  await expect(row).toContainText('−USD 10.00');
  await expect(row).toContainText('over');

  // Another month has nothing spent and keeps its own assignment.
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 0.00');
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('20');

  await rowAction(page, 'line Food', 'Delete');
  await page.getByRole('dialog', { name: 'Delete line Food?' }).getByRole('button', { name: 'Delete line' }).click();
  await expect(page.getByText('No budget lines yet.')).toBeVisible();
});

test('unspent budget carries to the next month and assignments are copied forward', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await navigateTo(page, 'Budget');
  const line = await openDialog(page, page.getByRole('button', { name: 'Add line' }), 'Add budget line');
  await line.getByLabel('Line name').fill('Food');
  await line.getByLabel('Carry over to the next month').selectOption({ label: 'Unspent amount only' });
  await line.getByRole('button', { name: 'Add line' }).click();
  await expect(line).toBeHidden();
  await expect(page.getByRole('row', { name: /^Food/ })).toBeVisible();

  // The month label changes once the new month is loaded; assigning earlier would still target the old month.
  const month = page.getByRole('navigation', { name: 'Month' }).locator('span');
  const thisMonth = await month.innerText();
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(month).not.toHaveText(thisMonth);
  await page.getByLabel('Assigned for Food').fill('80');
  await page.getByRole('button', { name: 'Set Food' }).click();
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 80.00');

  // The month after: nothing assigned yet, but the 80 unspent dollars arrive.
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 80.00');

  // Copying brings the assignment forward on top of the carried amount.
  await page.getByRole('button', { name: 'Copy previous month' }).click();
  await expect(page.getByRole('status')).toHaveText('Copied 1 assignment.');
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('80');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 160.00');
  await page.getByRole('button', { name: 'Copy previous month' }).click();
  await expect(page.getByRole('status')).toHaveText('Nothing to copy.');
});
