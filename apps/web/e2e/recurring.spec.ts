import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, signUpByApi, type Api } from './api';
import { gotoHydrated, navigateTo, rowAction } from './helpers';

async function openRecurring(page: Page): Promise<void> {
  await gotoHydrated(page, '/recurring');
  await expect(page.getByRole('heading', { level: 1, name: 'Recurring' })).toBeVisible();
}

/** Signs up with Wallet (500) through the API; with `rule`, also a monthly 120 "Rent" from 31 Jan 2026. */
async function seed(page: Page, rule: boolean): Promise<{ client: Api; ruleId?: string }> {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '500');
  if (!rule) return { client };
  const { id } = await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: '2026-01-31',
  });
  return { client, ruleId: id };
}

const rentRow = (page: Page) =>
  page.getByRole('table', { name: 'Recurring payments' }).getByRole('row', { name: /^Rent/ });

test('recurring payments ask for an account first', async ({ page }) => {
  await signUpByApi(page);
  await openRecurring(page);
  await expect(page.getByText(/Add an account first/)).toBeVisible();
});

test('a recurring payment is added through the form and listed as overdue among the upcoming payments', async ({
  page,
}) => {
  await seed(page, false);
  await openRecurring(page);
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();
  await page.getByLabel('Payment name').fill('Rent');
  await page.getByLabel('Payment amount').fill('120');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const row = rentRow(page);
  await expect(row).toContainText('Every month');
  await expect(row).toContainText('31 Jan 2026');
  await expect(row).toContainText('overdue');
  // The same rule is listed in the upcoming payments, overdue first.
  await expect(
    page.getByRole('table', { name: 'Upcoming recurring payments' }).getByRole('row', { name: /Rent/ }).first(),
  ).toContainText('31 Jan 2026');
});

test('a recurring payment is recorded as a transaction and moves to the next date, and Skip next skips one', async ({
  page,
}) => {
  await seed(page, true);
  await openRecurring(page);
  const row = rentRow(page);
  await expect(row).toContainText('31 Jan 2026');

  await page.getByRole('button', { name: 'Record recurring payment Rent' }).click();
  await expect(row).toContainText('28 Feb 2026');

  await rowAction(page, 'recurring payment Rent', 'Skip next');
  await expect(row).toContainText('31 Mar 2026');

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Rent/ })).toContainText('31 Jan 2026');
});

test('a paused recurring payment offers Resume and has nothing upcoming', async ({ page }) => {
  await seed(page, true);
  await openRecurring(page);
  const row = rentRow(page);

  await rowAction(page, 'recurring payment Rent', 'Pause');
  await expect(row).toContainText('paused');
  await page.getByRole('button', { name: 'More actions for recurring payment Rent' }).click();
  await expect(page.getByRole('menuitem', { name: 'Resume' })).toBeVisible();
  await page.keyboard.press('Escape');
  // A paused rule has nothing upcoming.
  await expect(page.getByRole('table', { name: 'Upcoming recurring payments' })).toHaveCount(0);
});

test('a deleted recurring payment leaves its recorded transactions', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  await openRecurring(page);

  await rowAction(page, 'recurring payment Rent', 'Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete recurring payment Rent?' });
  await expect(dialog).toContainText('Its 1 recorded or matched transaction is kept.');
  await dialog.getByRole('button', { name: 'Delete recurring payment' }).click();
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();

  // The recorded transaction stays.
  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
});

test('a paid occurrence blocks an earlier end date and a type change, and both forms say why', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  await openRecurring(page);

  await rowAction(page, 'recurring payment Rent', 'Edit');
  await page.getByLabel('Last payment date').fill('2026-02-01');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByRole('alert')).toContainText('1 occurrence after this date has a payment; unmatch it first');

  await navigateTo(page, 'Transactions');
  await page.getByRole('button', { name: 'Edit transaction Rent' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Edit transaction' });
  await dialog.getByLabel('Type').selectOption('income');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText('unmatch it from its recurring payment first');
});
