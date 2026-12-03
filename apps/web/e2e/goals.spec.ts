import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

async function openGoals(page: Page): Promise<void> {
  await gotoHydrated(page, '/goals');
  await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
}

test('goals ask for an account first', async ({ page }) => {
  await signUpByApi(page);
  await openGoals(page);
  await expect(page.getByText(/Add an account first/)).toBeVisible();
});

test('a goal is added and backed by an account, and shows its progress', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Savings', '250');
  await openGoals(page);
  await expect(page.getByText('No goals yet.')).toBeVisible();
  await page.getByLabel('Goal name').fill('Holiday');
  await page.getByLabel('Target amount').fill('1000');
  await page.getByRole('button', { name: 'Add goal' }).click();
  await expect(page.getByText('No accounts linked')).toBeVisible();

  await page.getByRole('button', { name: 'Accounts of Holiday' }).click();
  await page.getByLabel('How Savings backs Holiday').selectOption('share');
  await page.getByLabel('Value for Savings').fill('100');
  await page.getByRole('button', { name: 'Save accounts' }).click();
  await expect(page.getByText('25%', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Progress of Holiday' })).toHaveAttribute('aria-valuenow', '25');
  await expect(page.getByText('In progress')).toBeVisible();
});

test('a goal is paused and deleted', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Savings', '250');
  const goal = await client.send('POST', '/api/goals', { name: 'Holiday', currencyCode: 'USD', targetAmount: '1000' });
  await client.send('PUT', `/api/goals/${goal.id}/accounts`, { accounts: [{ accountId, sharePercent: '100' }] });
  await openGoals(page);
  await expect(page.getByText('In progress')).toBeVisible();

  await page.getByLabel('Status of Holiday').selectOption('paused');
  await expect(page.getByText(/In progress, paused/)).toBeVisible();

  await page.getByRole('button', { name: 'Delete goal Holiday' }).click();
  await page.getByRole('button', { name: 'Confirm delete goal Holiday' }).click();
  await expect(page.getByText('No goals yet.')).toBeVisible();
});
