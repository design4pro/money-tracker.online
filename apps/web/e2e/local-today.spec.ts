import { expect, test } from '@playwright/test';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated, openNewTransaction, watchHydration } from './helpers';

// 03:00 UTC on 15 June is still 14 June, 20:00, in Los Angeles.
const NOW = new Date('2026-06-15T03:00:00Z');
const LOCAL_TODAY = '2026-06-14';

test.use({ timezoneId: 'America/Los_Angeles' });

test("date fields default to today in the user's time zone, not in UTC, without a hydration mismatch", async ({
  page,
}) => {
  const hydration = watchHydration(page);
  await page.clock.setFixedTime(NOW);
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');

  // The recurring payment form is rendered on the server, which does not know the user's zone.
  await gotoHydrated(page, '/recurring');
  await expect(page.getByLabel('First payment date')).toHaveValue(LOCAL_TODAY);

  // The transaction form opens on the client.
  const dialog = await openNewTransaction(page);
  await expect(dialog.getByLabel('Date', { exact: true })).toHaveValue(LOCAL_TODAY);

  expect(hydration).toEqual([]);
});

test("a recurring payment due on the user's today is not overdue, though the UTC day is later", async ({ page }) => {
  const hydration = watchHydration(page);
  // 01:00 UTC on 15 June is still 14 June, 18:00, in Los Angeles.
  await page.clock.setFixedTime(new Date('2026-06-15T01:00:00Z'));
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');

  await gotoHydrated(page, '/recurring');
  await expect(page.getByLabel('First payment date')).toHaveValue(LOCAL_TODAY);
  await page.getByLabel('Payment name').fill('Rent');
  await page.getByLabel('Payment amount').fill('120');
  await page.getByRole('button', { name: 'Add payment' }).click();

  const rules = page.getByRole('table', { name: 'Recurring payments', exact: true });
  const upcoming = page.getByRole('table', { name: 'Upcoming recurring payments' });
  await expect(rules.getByRole('row', { name: /^Rent/ })).toContainText('14 Jun 2026');
  await expect(upcoming.getByRole('row', { name: /Rent/ }).first()).toContainText('14 Jun 2026');
  await expect(rules).not.toContainText('overdue');
  await expect(upcoming).not.toContainText('overdue');

  // A full load renders on the server first, then hydrates with the local date. This checks only the state after
  // hydration: the dev server uses the real date while the browser clock is fixed, so the server-render boundary is
  // pinned by the unit test in `test/forms.test.tsx`.
  await gotoHydrated(page, '/recurring');
  await expect(upcoming.getByRole('row', { name: /Rent/ }).first()).toContainText('14 Jun 2026');
  await expect(rules).not.toContainText('overdue');
  await expect(upcoming).not.toContainText('overdue');

  expect(hydration).toEqual([]);
});
