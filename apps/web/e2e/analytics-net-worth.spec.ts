import { expect, test, type Cookie, type Page } from '@playwright/test';

import { createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated, watchHydration } from './helpers';

const now = new Date();
const year = now.getUTCFullYear();
const today = now.toISOString().slice(0, 10);
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const dayName = (value: string) =>
  new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** From July last year to today: the first point is 930 (end of July), the last is today's 1,390. */
const SINCE_JULY = `from=${day(year - 1, 6, 1)}&to=${today}`;

// The tests only read the data, so one user per worker serves them all.
let auth: Cookie[] = [];

/** USD and a Wallet opened with 1,000: 70 out on 15 June last year, then 500 in and 40 out today. */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '1000');
    await createTransaction(client, { accountId, amount: '70', day: day(year - 1, 5, 15) });
    await createTransaction(client, { accountId, amount: '500', type: 'income' });
    await createTransaction(client, { accountId, amount: '40' });
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

const points = (page: Page, period = 'month') =>
  page
    .getByRole('table', { name: `Net worth by ${period}` })
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader') });
const change = (page: Page) => page.getByRole('group', { name: 'Change over the range' });
const chart = (page: Page, period = 'month') => page.getByRole('img', { name: `Net worth by ${period} chart` });

test('the tab opens on the range of the page, with the chart, the change and the points', async ({ page }) => {
  const hydration = watchHydration(page);
  await gotoHydrated(page, `/analytics?${SINCE_JULY}&granularity=quarter`);
  await page.getByRole('tab', { name: 'Net worth' }).click();

  await expect(page).toHaveURL(`/analytics/net-worth?${SINCE_JULY}&granularity=quarter`);
  await expect(page.getByRole('tab', { name: 'Net worth' })).toHaveAttribute('aria-selected', 'true');
  await expect(chart(page, 'quarter')).toBeVisible();
  // Newest first; the last point is today's.
  await expect(points(page, 'quarter').first()).toContainText(dayName(today));
  await expect(points(page, 'quarter').first()).toContainText('USD 1,390.00');
  await expect(points(page, 'quarter').last()).toContainText(dayName(day(year - 1, 8, 30)));
  await expect(points(page, 'quarter').last()).toContainText('USD 930.00');
  await expect(change(page)).toContainText('+USD 460.00');
  await expect(change(page)).toContainText('+49%');
  expect(hydration).toEqual([]);
});

test('the range control updates the URL and the points, and a reload keeps them', async ({ page }) => {
  await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);

  await page.getByRole('radio', { name: 'Year', exact: true }).click();
  await expect(page).toHaveURL(`/analytics/net-worth?${SINCE_JULY}&granularity=year`);
  await expect(points(page, 'year')).toHaveCount(2);
  await expect(points(page, 'year').last()).toContainText(dayName(day(year - 1, 11, 31)));

  await page.getByRole('combobox', { name: 'Range preset' }).click();
  await page.getByRole('option', { name: 'This month', exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/analytics/net-worth');
  await expect(points(page, 'year')).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Range preset' })).toHaveText('This month');
  await expect(points(page, 'year')).toContainText('USD 1,390.00');
});

test('a range that starts at 0 has no percentage', async ({ page }) => {
  await gotoHydrated(page, `/analytics/net-worth?from=${day(year - 3, 0, 1)}&to=${today}&granularity=year`);

  await expect(change(page)).toContainText('+USD 1,390.00');
  await expect(change(page)).toContainText('no previous data');
  await expect(change(page)).not.toContainText('%');
});

test('a range that has not started says there are no figures', async ({ page }) => {
  await gotoHydrated(page, `/analytics/net-worth?from=${year + 1}-01-01&to=${year + 1}-12-31`);

  await expect(
    page.getByText('No net worth to show: this range starts after today. Pick an earlier range.'),
  ).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('hidden amounts hide every figure, the chart tooltip included', async ({ page }) => {
  await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);
  await page.getByRole('button', { name: 'Hide amounts' }).click();

  const figure = /[A-Z]{3}\s\d/;
  const main = page.locator('#main');
  await expect(points(page).first()).toContainText('••••');
  await expect(change(page)).toContainText('••••');
  await expect(main).not.toContainText(figure);

  await chart(page).hover();
  const tooltip = page.locator('.recharts-tooltip-wrapper');
  await expect(tooltip).toContainText('Net worth');
  await expect(tooltip).toContainText('••••');
  await expect(tooltip).not.toContainText(figure);
});

test('an API error shows the page error state', async ({ page }) => {
  await gotoHydrated(page, '/analytics/net-worth');
  // The loader reaches the API through a server function, whose id names it; that one call answers 500.
  await page.route('**/_serverFn/**', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    return Buffer.from(id, 'base64url').toString().includes('getNetWorthHistoryFn')
      ? route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
      : route.fallback();
  });

  await page.getByRole('combobox', { name: 'Range preset' }).click();
  await page.getByRole('option', { name: 'This month', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This page didn’t load');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('the tab has no sideways scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);
  await expect(points(page).first()).toContainText('USD 1,390.00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test.describe('assets and liabilities', () => {
  let owing: Cookie[] = [];

  /** USD, a Wallet with 1,000 and a loan of 400, both opened today: assets 1,000, liabilities −400, net worth 600. */
  test.beforeAll(async ({ browser }) => {
    ({ cookies: owing } = await sharedUser(browser, async (client) => {
      await setBaseCurrency(client);
      await createAccount(client, 'Wallet', '1000');
      await createAccount(client, 'Car loan', '-400', { category: 'loan' });
    }));
  });

  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
    await context.addCookies(owing);
  });

  const lines = (page: Page) => chart(page).locator('.recharts-line');
  const series = (page: Page, name: string) =>
    page.getByRole('toolbar', { name: 'Also show on the chart' }).getByRole('button', { name });

  test('they are two more lines, each switched on and off, with their columns in the table', async ({ page }) => {
    await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);
    const table = page.getByRole('table', { name: 'Net worth by month' });

    await expect(table.getByRole('columnheader')).toHaveText(['Date', 'Net worth', 'Assets', 'Liabilities']);
    await expect(points(page).first().getByRole('cell')).toHaveText([
      /USD\s600\.00$/,
      /USD\s1,000\.00$/,
      /−USD\s400\.00$/,
    ]);
    await expect(lines(page)).toHaveCount(3);

    await series(page, 'Assets').click();
    await expect(series(page, 'Assets')).toHaveAttribute('aria-pressed', 'false');
    await expect(lines(page)).toHaveCount(2);
    await series(page, 'Liabilities').click();
    await expect(lines(page)).toHaveCount(1);
    // Net worth has no switch, and the table keeps every figure.
    await expect(series(page, 'Net worth')).toHaveCount(0);
    await expect(table.getByRole('columnheader')).toHaveCount(4);

    await series(page, 'Assets').click();
    await expect(lines(page)).toHaveCount(2);
  });

  test('hidden amounts hide them in the table and the chart tooltip', async ({ page }) => {
    await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);
    await page.getByRole('button', { name: 'Hide amounts' }).click();

    const figure = /[A-Z]{3}\s\d/;
    await expect(points(page).first().getByText('••••')).toHaveCount(3);
    await expect(page.locator('#main')).not.toContainText(figure);

    await chart(page).hover();
    const tooltip = page.locator('.recharts-tooltip-wrapper');
    await expect(tooltip).toContainText('Assets');
    await expect(tooltip).toContainText('Liabilities');
    await expect(tooltip.getByText('••••')).toHaveCount(3);
    await expect(tooltip).not.toContainText(figure);
  });

  test('the chart narrows with the window', async ({ page }) => {
    await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);
    await expect(lines(page)).toHaveCount(3);

    await page.setViewportSize({ width: 320, height: 800 });
    await expect
      .poll(async () => {
        const box = (await chart(page).boundingBox())!;
        return box.x + box.width;
      })
      .toBeLessThanOrEqual(320);
  });

  test('every figure fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await gotoHydrated(page, `/analytics/net-worth?${SINCE_JULY}`);

    const amounts = points(page).first().locator('[data-slot="money"]');
    await expect(amounts).toHaveText([/USD\s600\.00/, /USD\s1,000\.00/, /−USD\s400\.00/]);
    for (const amount of await amounts.all()) {
      await amount.scrollIntoViewIfNeeded();
      await expect(amount).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});
