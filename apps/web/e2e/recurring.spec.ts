import { expect, test } from '@playwright/test';

import { addAccount, navigateTo, rowAction, signUp } from './helpers';

test('a recurring payment is recorded as a transaction, moves to the next date and can be paused and deleted', async ({
  page,
}) => {
  await signUp(page);
  await navigateTo(page, 'Recurring');
  await expect(page.getByText(/Add an account first/)).toBeVisible();

  await navigateTo(page, 'Accounts');
  await addAccount(page, 'Wallet', '500');

  await navigateTo(page, 'Recurring');
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();
  await page.getByLabel('Payment name').fill('Rent');
  await page.getByLabel('Payment amount').fill('120');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const row = page.getByRole('table', { name: 'Recurring payments' }).getByRole('row', { name: /^Rent/ });
  await expect(row).toContainText('Every month');
  await expect(row).toContainText('31 Jan 2026');
  await expect(row).toContainText('overdue');
  // The same rule is listed in the upcoming payments, overdue first.
  await expect(
    page.getByRole('table', { name: 'Upcoming recurring payments' }).getByRole('row', { name: /Rent/ }).first(),
  ).toContainText('31 Jan 2026');

  await page.getByRole('button', { name: 'Record recurring payment Rent' }).click();
  await expect(row).toContainText('28 Feb 2026');

  await rowAction(page, 'recurring payment Rent', 'Skip next');
  await expect(row).toContainText('31 Mar 2026');

  await rowAction(page, 'recurring payment Rent', 'Pause');
  await expect(row).toContainText('paused');
  await page.getByRole('button', { name: 'More actions for recurring payment Rent' }).click();
  await expect(page.getByRole('menuitem', { name: 'Resume' })).toBeVisible();
  await page.keyboard.press('Escape');
  // A paused rule has nothing upcoming.
  await expect(page.getByRole('table', { name: 'Upcoming recurring payments' })).toHaveCount(0);

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Rent/ })).toContainText('31 Jan 2026');

  await navigateTo(page, 'Recurring');
  await rowAction(page, 'recurring payment Rent', 'Delete');
  await page
    .getByRole('dialog', { name: 'Delete recurring payment Rent?' })
    .getByRole('button', { name: 'Delete recurring payment' })
    .click();
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();

  // The recorded transaction stays.
  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
});
