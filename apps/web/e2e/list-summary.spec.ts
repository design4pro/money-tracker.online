import { expect, test, type Page } from '@playwright/test';

import { api, at, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

/**
 * Signs up with a USD base currency and a Wallet (1,000) and Savings account. The Wallet gets expenses of 10 and 20, an
 * income of 100 and a transfer of 50 to Savings.
 */
async function seed(page: Page): Promise<void> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  const wallet = await createAccount(client, 'Wallet', '1000');
  const savings = await createAccount(client, 'Savings', '0');
  await createTransaction(client, { accountId: wallet, amount: '10', note: 'Alpha' });
  await createTransaction(client, { accountId: wallet, amount: '20', note: 'Beta' });
  await createTransaction(client, { accountId: wallet, amount: '100', type: 'income', note: 'Pay' });
  await client.send('POST', '/api/transfers', {
    fromAccountId: wallet,
    toAccountId: savings,
    fromAmount: '50',
    toAmount: '50',
    time: at(),
  });
}

const summary = (page: Page) => page.getByRole('group', { name: 'List summary' });

test('the line above the table totals every transaction of the filter, and ticked rows switch it to theirs', async ({
  page,
}) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');

  // Four transactions: the transfer counts once, apart from income and expense.
  await expect(summary(page)).toContainText('4 transactions');
  await expect(summary(page)).toContainText(/Income\s*\+USD\s100\.00/);
  await expect(summary(page)).toContainText(/Expense\s*−USD\s30\.00/);
  await expect(summary(page)).toContainText(/Net\s*\+USD\s70\.00/);
  await expect(summary(page)).toContainText(/Transfers\s*USD\s50\.00/);

  await page.getByRole('checkbox', { name: 'Select transaction Alpha' }).check();
  await expect(summary(page)).toContainText('1 transaction selected');
  await expect(summary(page)).toContainText(/Expense\s*−USD\s10\.00/);
  await expect(summary(page)).toContainText(/Net\s*−USD\s10\.00/);
  await expect(summary(page)).not.toContainText('Transfers');

  await page.getByRole('checkbox', { name: 'Select transaction Pay' }).check();
  await expect(summary(page)).toContainText('2 transactions selected');
  await expect(summary(page)).toContainText(/Net\s*\+USD\s90\.00/);

  const all = page.getByRole('checkbox', { name: 'Select all transactions on this page' });
  await all.check();
  await expect(summary(page)).toContainText('3 transactions selected');
  await all.uncheck();
  await expect(summary(page)).toContainText('4 transactions');
  await expect(summary(page)).not.toContainText('selected');
  await expect(summary(page)).toContainText(/Transfers\s*USD\s50\.00/);
});

test('the line follows the filters, leaves Transfers out when there are none, and is not shown in the trash', async ({
  page,
}) => {
  await seed(page);
  await gotoHydrated(page, '/transactions?q=Alpha');
  await expect(summary(page)).toContainText('1 transaction');
  await expect(summary(page)).toContainText(/Expense\s*−USD\s10\.00/);
  await expect(summary(page)).not.toContainText('Transfers');

  await gotoHydrated(page, '/transactions?trashed=true');
  await expect(page.getByRole('heading', { name: 'Trash', exact: true })).toBeVisible();
  await expect(summary(page)).toHaveCount(0);
});

test('the line wraps on a phone without spilling out of the page', async ({ page }) => {
  await seed(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoHydrated(page, '/transactions');
  await expect(summary(page)).toContainText('4 transactions');
  await expect(summary(page)).toContainText('Transfers');

  const fits = await summary(page).evaluate((el) => ({
    inside: el.scrollWidth <= el.clientWidth,
    page: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    lines: el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight) * 1.5,
  }));
  expect(fits.inside).toBe(true);
  expect(fits.page).toBe(true);
  expect(fits.lines).toBe(true);
});
