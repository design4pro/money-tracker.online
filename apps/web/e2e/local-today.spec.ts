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
