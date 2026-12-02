import { expect, test } from '@playwright/test';

import { navigateTo, openNewTransaction, signUp, submitTransaction } from './helpers';

test('a budget line gets an amount, counts the spending of its categories and can be removed', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await navigateTo(page, 'Accounts');
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('500');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount').fill('30');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Food & drinks' });
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Food & drinks/ })).toBeVisible();

  await navigateTo(page, 'Budget');
  await expect(page.getByText('No budget lines yet.')).toBeVisible();
  await page.getByLabel('Line name').fill('Food');
  await page.getByRole('checkbox', { name: 'Food & drinks', exact: true }).check();
  await page.getByRole('button', { name: 'Add line' }).click();
  const row = page.getByRole('row', { name: /^Food/ });
  await expect(row).toContainText('$30.00');

  await page.getByLabel('Assigned for Food').fill('20');
  await page.getByRole('button', { name: 'Set Food' }).click();
  await expect(row).toContainText('-$10.00');
  await expect(row).toContainText('over');

  // Another month has nothing spent and keeps its own assignment.
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('$0.00');
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('20');

  await page.getByRole('button', { name: 'Delete line Food' }).click();
  await page.getByRole('button', { name: 'Confirm delete line Food' }).click();
  await expect(page.getByText('No budget lines yet.')).toBeVisible();
});

test('unspent budget carries to the next month and assignments are copied forward', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByLabel('Currency').selectOption({ label: 'USD - US Dollar' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');

  await navigateTo(page, 'Budget');
  await page.getByLabel('Line name').fill('Food');
  await page.getByLabel('Carry over to the next month').selectOption({ label: 'Unspent amount only' });
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.getByRole('row', { name: /^Food/ })).toBeVisible();

  // The month label changes once the new month is loaded; assigning earlier would still target the old month.
  const month = page.getByRole('navigation', { name: 'Month' }).locator('span');
  const thisMonth = await month.innerText();
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(month).not.toHaveText(thisMonth);
  await page.getByLabel('Assigned for Food').fill('80');
  await page.getByRole('button', { name: 'Set Food' }).click();
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('$80.00');

  // The month after: nothing assigned yet, but the 80 unspent dollars arrive.
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('$80.00');

  // Copying brings the assignment forward on top of the carried amount.
  await page.getByRole('button', { name: 'Copy assignments from previous month' }).click();
  await expect(page.getByRole('status')).toHaveText('Copied 1 assignment.');
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('80');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('$160.00');
  await page.getByRole('button', { name: 'Copy assignments from previous month' }).click();
  await expect(page.getByRole('status')).toHaveText('Nothing to copy.');
});
