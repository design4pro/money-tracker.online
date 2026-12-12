import { expect, test, type Locator, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

/** Signs up with "Money back" refunding the expense "Shoes", and "Coffee" with no refund link. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const accountId = await createAccount(client, 'Wallet', '1000');
  const originalId = await createTransaction(client, { accountId, amount: '80', note: 'Shoes' });
  const refundId = await createTransaction(client, { accountId, amount: '30', type: 'income', note: 'Money back' });
  await createTransaction(client, { accountId, amount: '4', note: 'Coffee' });
  await client.send('POST', '/api/refund-links', { originalId, refundId });
}

/** Each marker is visible text, so a screen reader reads it as part of its row. */
async function expectMarkers(table: Locator) {
  const row = (note: string) => table.getByRole('row', { name: new RegExp(note) });
  await expect(row('Money back').getByText('Refund', { exact: true })).toBeVisible();
  await expect(row('Money back')).toHaveAccessibleName(/\bRefund\b/);
  await expect(row('Shoes').getByText('Refunded', { exact: true })).toBeVisible();
  await expect(row('Shoes')).toHaveAccessibleName(/\bRefunded\b/);
  await expect(row('Coffee')).toBeVisible();
  await expect(row('Coffee')).not.toContainText(/Refund/);
}

test('the transactions list marks a refund and the refunded transaction', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');
  await expectMarkers(page.getByRole('table', { name: 'Transactions' }));

  await page.setViewportSize({ width: 375, height: 800 });
  await expectMarkers(page.getByRole('table', { name: 'Transactions' }));
});

test('the Latest transactions widget marks a refund and the refunded transaction', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/dashboard');
  await expectMarkers(page.getByRole('table', { name: 'Newest transactions' }));

  await page.setViewportSize({ width: 375, height: 800 });
  await expectMarkers(page.getByRole('table', { name: 'Newest transactions' }));
});
