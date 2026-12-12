import { expect, test } from '@playwright/test';

import { seedSampleData, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

// The dashboard widgets; each shows its own empty sentence when it has nothing to draw.
const WIDGETS = [
  'Balance trend',
  'Net worth',
  'Cash flow',
  'Expenses structure',
  'Latest transactions',
  'Categories watchlist',
  'Credit utilization',
  'Recurring',
  'Budget',
  'Goals',
  'FIRE progress',
];

test('a user seeded with the sample data sees every dashboard widget filled', async ({ page }) => {
  await signUpByApi(page);
  await seedSampleData(page);
  await gotoHydrated(page, '/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

  for (const name of WIDGETS) {
    const widget = page.getByRole('region', { name, exact: true });
    await expect(widget, name).toBeVisible();
    await expect(
      widget.getByText(/could not be loaded|^No |^Nothing |^Add an account|has no exchange rate yet/),
      name,
    ).toHaveCount(0);
  }

  await expect(page.getByRole('region', { name: 'Credit utilization', exact: true })).toContainText('Travel card');
  await expect(page.getByRole('region', { name: 'Goals', exact: true })).toContainText('Emergency fund');
});

test('the sample data has the weekend trip on the transaction groups page', async ({ page }) => {
  await signUpByApi(page);
  await seedSampleData(page);
  await gotoHydrated(page, '/transaction-groups');

  const row = page.getByRole('row', { name: /Weekend in Kraków/ });
  // Count, then the first and last day, then the net (all expenses, so below zero).
  await expect(row).toContainText('4 transactions');
  await expect(row).toContainText(/\d{4}.* – .*\d{4}/);
  await expect(row).toContainText(/−USD\s\d/);
});

test('seeding a user who already has a ledger is refused and changes nothing', async ({ page }) => {
  await signUpByApi(page);
  await seedSampleData(page);
  const before = await (await page.request.get('/api/accounts')).json();

  const baseURL = test.info().project.use.baseURL!;
  const again = await page.request.post('/api/dev/sample-data', {
    data: { seed: 2 },
    headers: { origin: new URL(baseURL).origin },
  });
  expect(again.status()).toBe(409);
  expect(await (await page.request.get('/api/accounts')).json()).toEqual(before);
});
