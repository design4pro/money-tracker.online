import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, setBaseCurrency, signUpByApi } from './api';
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

/** The real UTC day `days` from today, as `YYYY-MM-DD`: the dev server renders with the real date. */
function utcDay(days = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
}

/** Signs up with USD as the base currency and a Wallet, and adds a monthly 25 expense per `[name, first date]`. */
async function seedRules(page: Page, rules: [string, string][]) {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  const accountId = await createAccount(client, 'Wallet', '100');
  for (const [name, startDate] of rules) {
    await client.send('POST', '/api/recurring', {
      name,
      accountId,
      type: 'expense',
      amount: '25',
      unit: 'month',
      startDate,
    });
  }
}

/**
 * The dashboard's Recurring rows by name and its payment count, which must equal the rows of the Recurring page's
 * upcoming table at its default 30 days.
 */
async function dashboardRecurring(page: Page) {
  await gotoHydrated(page, '/dashboard');
  const widget = page.getByRole('region', { name: 'Recurring', exact: true });
  const table = widget.getByRole('table', { name: 'Recurring payments in the next 30 days' });
  const count = Number((await widget.getByText(/^\d+ payments?/).textContent())!.match(/^\d+/)![0]);
  return { widget, row: (name: string) => table.getByRole('row', { name: new RegExp(name) }).first(), count };
}

async function expectSameCountOnRecurring(page: Page, count: number) {
  await gotoHydrated(page, '/recurring');
  await expect(page.getByRole('table', { name: 'Upcoming recurring payments' }).locator('tbody tr')).toHaveCount(count);
}

test("the dashboard's Recurring calls a payment due on the user's today due soon, though the UTC day is later", async ({
  page,
}) => {
  const hydration = watchHydration(page);
  // 03:00 UTC is still the day before, 19:00 or 20:00, in Los Angeles.
  await page.clock.setFixedTime(new Date(`${utcDay()}T03:00:00Z`));
  await seedRules(page, [['Rent', utcDay(-1)]]);

  const { widget, row, count } = await dashboardRecurring(page);
  await expect(row('Rent')).toContainText('due soon');
  await expect(widget).not.toContainText('overdue');
  await expectSameCountOnRecurring(page, count);
  expect(hydration).toEqual([]);
});

test.describe('fourteen hours ahead of UTC', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });

  test("the dashboard's Recurring calls a payment overdue only when it is before the user's today", async ({
    page,
  }) => {
    const hydration = watchHydration(page);
    // 12:00 UTC is 02:00 the next day on Kiritimati, so the UTC today is already past there.
    await page.clock.setFixedTime(new Date(`${utcDay()}T12:00:00Z`));
    await seedRules(page, [
      ['Rent', utcDay()],
      ['Phone', utcDay(1)],
    ]);

    const { widget, row, count } = await dashboardRecurring(page);
    await expect(row('Rent')).toContainText('overdue');
    await expect(row('Phone')).toContainText('due soon');
    await expect(row('Phone')).not.toContainText('overdue');
    await expect(widget).toContainText('1 overdue');
    await expectSameCountOnRecurring(page, count);
    expect(hydration).toEqual([]);
  });
});
