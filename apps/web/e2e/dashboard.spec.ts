import { expect, test, type Cookie } from '@playwright/test';

import { categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

/** USD as the base currency, a Wallet of 1,000, a 40 Food & drinks expense and a 300 income today. */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '1000');
    const food = (await categoryIds(client))['Food & drinks'];
    await createTransaction(client, { accountId, amount: '40', categoryId: food });
    await createTransaction(client, { accountId, amount: '300', type: 'income' });
  }));
});

test.beforeEach(async ({ context, page }) => {
  await context.addCookies(auth);
  await gotoHydrated(page, '/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
});

test('the dashboard summarises the month and ranks spending by category', async ({ page }) => {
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
});

test('the previous month has no activity but keeps the net worth', async ({ page }) => {
  await expect(page.getByRole('group', { name: 'Net worth' })).toContainText('USD 1,260.00');
  // The net worth is a balance rather than a flow.
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page.getByText('No spending this month.')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Income' })).toContainText('USD 0.00');
  await expect(page.getByRole('group', { name: 'Net worth' })).toContainText('USD 1,260.00');
});
