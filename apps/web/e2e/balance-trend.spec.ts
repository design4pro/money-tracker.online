import { expect, test, type Cookie } from '@playwright/test';

import { createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];
let walletId = '';

/**
 * USD as the base currency, a Wallet of 1,000 with a 40 expense and a 300 income today (1,260), Savings of 500 and an
 * empty account of 0. The net worth is 1,760.
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    walletId = await createAccount(client, 'Wallet', '1000');
    await createAccount(client, 'Savings', '500');
    await createAccount(client, 'Spare', '0');
    await createTransaction(client, { accountId: walletId, amount: '40' });
    await createTransaction(client, { accountId: walletId, amount: '300', type: 'income' });
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

test('Today in Balance trend is the figure Net worth shows', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const trend = page.getByRole('region', { name: 'Balance trend' });
  const worth = page.getByRole('region', { name: 'Net worth', exact: true });
  await expect(worth).toContainText('USD 1,760.00');
  await expect(trend).toContainText('Today');
  await expect(trend).toContainText('USD 1,760.00');
  await expect(trend.getByRole('img', { name: 'Balance by day chart' })).toBeVisible();
  await expect(trend.getByRole('table', { name: 'Balance by day' })).toBeVisible();
});

test('picking an account puts it in the URL and updates the figures', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const trend = page.getByRole('region', { name: 'Balance trend' });
  await expect(trend).toContainText('USD 1,760.00');
  await trend.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'Wallet' }).click();
  await expect(page).toHaveURL(new RegExp(`account=${walletId}`));
  await expect(trend).toContainText('USD 1,260.00');
  await expect(trend.getByRole('combobox', { name: 'Account' })).toHaveText('Wallet');

  await trend.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'All accounts' }).click();
  await expect(page).not.toHaveURL(/account=/);
  await expect(trend).toContainText('USD 1,760.00');
});

test('an account with no balance shows the empty state', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const trend = page.getByRole('region', { name: 'Balance trend' });
  await trend.getByRole('combobox', { name: 'Account' }).click();
  await page.getByRole('option', { name: 'Spare' }).click();
  await expect(trend.getByText(/No balance history for/)).toBeVisible();
  await expect(trend.getByRole('link', { name: 'Add a transaction' })).toHaveAttribute('href', '/transactions');
});

test('the chart takes no Tab focus', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const chart = page.getByRole('region', { name: 'Balance trend' }).locator('[role="img"][data-slot="chart"]');
  await expect(chart).toBeVisible();
  const stops = await chart.evaluate(
    (element) =>
      [element, ...element.querySelectorAll('*')].filter((node) => (node as HTMLElement).tabIndex >= 0).length,
  );
  expect(stops).toBe(0);
});
