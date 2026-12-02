import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

test('a goal is backed by an account, shows its progress and can be paused and deleted', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Goals');
  await expect(page.getByText(/Add an account first/)).toBeVisible();

  await navigateTo(page, 'Accounts');
  await page.getByLabel('Name', { exact: true }).fill('Savings');
  await page.getByLabel('Opening balance').fill('250');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Savings/ })).toBeVisible();

  await navigateTo(page, 'Goals');
  await expect(page.getByText('No goals yet.')).toBeVisible();
  await page.getByLabel('Goal name').fill('Holiday');
  await page.getByLabel('Target amount').fill('1000');
  await page.getByRole('button', { name: 'Add goal' }).click();
  await expect(page.getByText('No accounts linked')).toBeVisible();

  await page.getByRole('button', { name: 'Accounts of Holiday' }).click();
  await page.getByLabel('How Savings backs Holiday').selectOption('share');
  await page.getByLabel('Value for Savings').fill('100');
  await page.getByRole('button', { name: 'Save accounts' }).click();
  await expect(page.getByText(/\(25%\)/)).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Progress of Holiday' })).toHaveAttribute('value', '25');
  await expect(page.getByText('In progress')).toBeVisible();

  await page.getByLabel('Status of Holiday').selectOption('paused');
  await expect(page.getByText(/In progress, paused/)).toBeVisible();

  await page.getByRole('button', { name: 'Delete goal Holiday' }).click();
  await page.getByRole('button', { name: 'Confirm delete goal Holiday' }).click();
  await expect(page.getByText('No goals yet.')).toBeVisible();
});
