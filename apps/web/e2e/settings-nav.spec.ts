import { expect, test } from '@playwright/test';

import { api, categoryIds, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated, navigateTo, PASSWORD } from './helpers';

test('the old URLs of Categories, Tags, Payees and Import and export lead to their Settings pages', async ({
  page,
}) => {
  await signUpByApi(page);
  // A permanent redirect, so browsers and search engines remember the new address.
  const response = await page.request.get('/tags', { maxRedirects: 0 });
  expect(response.status()).toBe(301);
  expect(response.headers()['location']).toMatch(/\/settings\/tags$/);

  for (const [from, to, heading] of [
    ['/categories', '/settings/categories', 'Categories'],
    ['/tags', '/settings/tags', 'Tags'],
    ['/payees', '/settings/payees', 'Payees'],
    ['/data', '/settings/data', 'Import and export'],
  ] as const) {
    await page.goto(from);
    await expect(page).toHaveURL(new RegExp(`${to}$`));
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test('a signed-out visit to an old URL signs in first, then lands on the Settings page', async ({ page, context }) => {
  const email = await signUpByApi(page);
  await context.clearCookies();

  await page.goto('/tags');
  await expect(page).toHaveURL(/\/login\?redirect=%2Ftags/);
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/tags$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Tags' })).toBeVisible();
});

test('the Settings navigation marks the open sub-page', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/dashboard');
  await navigateTo(page, 'Tags');
  const settings = page.getByRole('navigation', { name: 'Settings' });
  await expect(settings.getByRole('link', { name: 'Tags' })).toHaveAttribute('aria-current', 'page');
  await expect(settings.getByRole('link', { name: 'General' })).not.toHaveAttribute('aria-current');
  await expect(page).toHaveTitle('Tags - Settings - money-tracker.online');

  await settings.getByRole('link', { name: 'General' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(settings.getByRole('link', { name: 'General' })).toHaveAttribute('aria-current', 'page');

  await settings.getByRole('link', { name: 'Sign-in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign-in' })).toBeVisible();
  await expect(page).toHaveTitle('Sign-in - Settings - money-tracker.online');
});

test('Analytics asks for a base currency first', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/dashboard');
  await navigateTo(page, 'Analytics');
  await expect(page.getByText('Choose a base currency in')).toBeVisible();
});

test('Analytics shows cash flow and spending with their tables', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  const accountId = await createAccount(client, 'Wallet', '1000');
  await createTransaction(client, {
    accountId,
    amount: '40',
    categoryId: (await categoryIds(client))['Food & drinks'],
  });

  await gotoHydrated(page, '/analytics');
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Cash flow', exact: true })).toBeVisible();
  await expect(page.locator('[role="img"][data-slot="chart"]')).toHaveCount(3);
  await expect(page.getByRole('table', { name: 'Income and expenses by month' }).getByRole('row')).toHaveCount(13);
  await expect(page.getByRole('table', { name: 'Spending by category' })).toContainText('Food & drinks');
  await expect(page.getByRole('table', { name: 'Money flow figures' })).toContainText('Food & drinks');
});
