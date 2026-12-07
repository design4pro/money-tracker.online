import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

/** The first day of the month `back` months before this one (UTC), as `YYYY-MM-DD`. */
function firstOfMonth(back: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 10);
}

/**
 * USD as the base currency and a Wallet. Last month: Food & drinks 80, Groceries (under Food & drinks) 20 and
 * Transport 80, 180 in all. This month: Food & drinks 90 (+12.5%), Groceries 60 (+200%), Transport 40 (−50%) and
 * Health 30 (new), 220 in all (+22.2%). The watchlist rolls Groceries into Food & drinks: 150 against 100 (+50%).
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '5000');
    const id = await categoryIds(client);
    const spend = (name: string, amount: string, day?: string) =>
      createTransaction(client, { accountId, amount, categoryId: id[name], day });
    const lastMonth = firstOfMonth(1);
    await spend('Food & drinks', '80', lastMonth);
    await spend('Groceries', '20', lastMonth);
    await spend('Transport', '80', lastMonth);
    await spend('Food & drinks', '90');
    await spend('Groceries', '60');
    await spend('Transport', '40');
    await spend('Health', '30');
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

const expenses = (page: Page) => page.locator('[data-widget="expenses-structure"]');
const watchlist = (page: Page) => page.locator('[data-widget="categories-watchlist"]');

/** The text of a row's badge. */
const badgeOf = (row: Locator) => row.locator('[data-slot="badge"]');

test('Expenses structure compares each category and the total with last month', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  const table = expenses(page).getByRole('table', { name: 'Spending by category' });
  await expect(table.getByRole('columnheader', { name: 'vs last month' })).toBeVisible();
  const row = (name: string) =>
    table.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });

  await expect(badgeOf(row('Food & drinks'))).toHaveText('+12.5%');
  await expect(badgeOf(row('Food & drinks / Groceries'))).toHaveText('+200%');
  await expect(badgeOf(row('Transport'))).toHaveText('−50%');
  await expect(badgeOf(row('Health'))).toHaveText('New');
  // Spending is a cost: a rise is red and a fall green.
  await expect(badgeOf(row('Food & drinks'))).toHaveClass(/text-danger/);
  await expect(badgeOf(row('Transport'))).toHaveClass(/text-success/);

  const headline = expenses(page).getByRole('group', { name: 'Total against the previous month' });
  await expect(headline).toContainText('+22.2%');
  await expect(headline).toContainText('vs previous month');
});

test('at 1280px every category name in Expenses structure is readable beside the comparison column', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoHydrated(page, '/dashboard');
  const table = expenses(page).getByRole('table', { name: 'Spending by category' });
  await expect(table.getByRole('rowheader', { name: 'Food & drinks / Groceries', exact: true })).toBeVisible();
  const names = await table.getByRole('rowheader').evaluateAll((cells) =>
    cells.map((cell) => {
      const label = cell.querySelector<HTMLElement>('.truncate')!;
      return {
        text: label.textContent!,
        // The name has room for all of its text: nothing is cut to an ellipsis.
        cut: label.scrollWidth > label.clientWidth,
        shown: label.getBoundingClientRect().width,
      };
    }),
  );
  expect(names.map((name) => name.text)).toEqual(
    expect.arrayContaining(['Food & drinks', 'Food & drinks / Groceries', 'Transport', 'Health']),
  );
  for (const name of names) expect(name.cut, `${name.text} is cut off (${name.shown}px shown)`).toBe(false);
});

test('Hide amounts masks the amounts and keeps the badges and the sparklines', async ({ page }) => {
  await gotoHydrated(page, '/dashboard');
  await page.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Hide amounts' }).click();
  for (const widget of [expenses(page), watchlist(page)]) {
    await expect(widget).not.toContainText(/[A-Z]{3}\s\d/);
  }
  await expect(badgeOf(expenses(page).getByRole('row', { name: /^Transport/ }))).toHaveText('−50%');
  await expect(badgeOf(watchlist(page).getByRole('row', { name: /^Food & drinks/ }))).toHaveText('+50%');
  await expect(watchlist(page).getByRole('img', { name: 'Food & drinks, last 6 months' })).toBeVisible();
});

test('the watchlist lists the top categories with this month and the change, and each sparkline is a named image', async ({
  page,
}) => {
  await gotoHydrated(page, '/dashboard');
  const widget = watchlist(page);
  await expect(widget).toContainText('Top categories, last 6 months');
  const table = widget.getByRole('table', { name: 'Watched categories by month' });
  await expect(table.getByRole('rowheader')).toHaveText(['Food & drinks', 'Transport', 'Health']);

  const food = table.getByRole('row', { name: /^Food & drinks/ });
  await expect(food).toContainText('USD 150.00');
  await expect(badgeOf(food)).toHaveText('+50%');
  await expect(badgeOf(table.getByRole('row', { name: /^Transport/ }))).toHaveText('−50%');
  await expect(badgeOf(table.getByRole('row', { name: /^Health/ }))).toHaveText('New');

  for (const name of ['Food & drinks', 'Transport', 'Health']) {
    const sparkline = widget.getByRole('img', { name: `${name}, last 6 months` });
    await expect(sparkline).toBeVisible();
    // A chart is never a Tab stop.
    expect(await sparkline.locator('[tabindex]:not([tabindex="-1"])').count(), `${name}: focus stops`).toBe(0);
  }
  await expect(widget.getByRole('list', { name: 'Food & drinks by month' }).getByRole('listitem')).toHaveCount(6);
});

test('the Open analytics link keeps the month shown', async ({ page }) => {
  const previous = firstOfMonth(1).slice(0, 7);
  await gotoHydrated(page, `/dashboard?month=${previous}`);
  await expect(watchlist(page).getByRole('link', { name: 'Open analytics' })).toHaveAttribute(
    'href',
    `/analytics?month=${previous}`,
  );
  // Last month's own comparison has nothing before it.
  const food = expenses(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'Food & drinks', exact: true }) });
  await expect(badgeOf(food)).toHaveText('New');
});

test('a user with an account and no spending sees the empty states', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signUpByApi(page);
    const client = api(page);
    await setBaseCurrency(client);
    await createAccount(client, 'Wallet', '100');
    await gotoHydrated(page, '/dashboard');
    await expect(expenses(page)).toContainText('No spending this month.');
    await expect(watchlist(page)).toContainText('No spending in the last 6 months.');
    await expect(watchlist(page).getByRole('link', { name: 'Add one on Transactions' })).toHaveAttribute(
      'href',
      '/transactions',
    );
  } finally {
    await context.close();
  }
});

for (const viewport of [
  { name: 'phone', width: 375 },
  { name: 'desktop', width: 1280 },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`both widgets have no WCAG 2.2 AA violations and no sideways scroll at ${viewport.name} width (${scheme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: 900 });
      await page.emulateMedia({ colorScheme: scheme });
      await gotoHydrated(page, '/dashboard');
      await expect(watchlist(page).getByRole('img', { name: 'Health, last 6 months' })).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      const { violations } = await new AxeBuilder({ page })
        .include('[data-widget="expenses-structure"]')
        .include('[data-widget="categories-watchlist"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
      const overflow = await page.evaluate(() =>
        [document.documentElement, document.getElementById('main')!].map((root) => root.scrollWidth - root.clientWidth),
      );
      expect(overflow, 'sideways scroll').toEqual([0, 0]);
      for (const widget of [expenses(page), watchlist(page)]) {
        const sideways = await widget.evaluate((card) => card.scrollWidth - card.clientWidth);
        expect(sideways, 'a widget wider than its card').toBeLessThanOrEqual(0);
      }
    });
  }
}
