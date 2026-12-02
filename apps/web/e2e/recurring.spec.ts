import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

test('a recurring payment is recorded as a transaction, moves to the next date and can be paused and deleted', async ({
  page,
}) => {
  await signUp(page);
  await navigateTo(page, 'Recurring');
  await expect(page.getByText(/Add an account first/)).toBeVisible();

  await navigateTo(page, 'Accounts');
  await page.getByLabel('Name', { exact: true }).fill('Wallet');
  await page.getByLabel('Opening balance').fill('500');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: /Wallet/ })).toBeVisible();

  await navigateTo(page, 'Recurring');
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();
  await page.getByLabel('Payment name').fill('Rent');
  await page.getByLabel('Payment amount').fill('120');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const row = page.getByRole('table', { name: 'Recurring payments' }).getByRole('row', { name: /^Rent/ });
  await expect(row).toContainText('Every month');
  await expect(row).toContainText('2026-01-31');
  await expect(row).toContainText('overdue');
  // The same rule is listed in the upcoming payments, overdue first.
  await expect(
    page.getByRole('table', { name: 'Upcoming recurring payments' }).getByRole('row', { name: /Rent/ }).first(),
  ).toContainText('2026-01-31');

  await page.getByRole('button', { name: 'Record Rent now' }).click();
  await expect(row).toContainText('2026-02-28');

  await page.getByRole('button', { name: 'Skip next Rent' }).click();
  await expect(row).toContainText('2026-03-31');

  await page.getByRole('button', { name: 'Pause Rent' }).click();
  await expect(row).toContainText('paused');
  await expect(page.getByRole('button', { name: 'Resume Rent' })).toBeVisible();
  // A paused rule has nothing upcoming.
  await expect(page.getByRole('table', { name: 'Upcoming recurring payments' })).toHaveCount(0);

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Rent/ })).toContainText('1/31/2026');

  await navigateTo(page, 'Recurring');
  await page.getByRole('button', { name: 'Delete recurring payment Rent' }).click();
  await page.getByRole('button', { name: 'Confirm delete Rent' }).click();
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();

  // The recorded transaction stays.
  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
});
