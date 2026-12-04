import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';

import { at, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

/** The first day of last month (UTC), as `YYYY-MM-DD`. */
function firstOfLastMonth(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
}

/**
 * USD as the base currency, a Wallet of 1,000 and Savings of 500. Today: a 40 Food & drinks expense at "Corner shop"
 * tagged "household", a 300 income and a 100 transfer from Wallet to Savings. The 1st of last month: a 25 expense.
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const wallet = await createAccount(client, 'Wallet', '1000');
    const savings = await createAccount(client, 'Savings', '500');
    const food = (await categoryIds(client))['Food & drinks'];
    const shop = await createTransaction(client, { accountId: wallet, amount: '40', categoryId: food });
    const payee = await client.send('POST', '/api/payees', { name: 'Corner shop' });
    await client.send('PUT', `/api/transactions/${shop}/payee`, { payeeId: payee.id });
    const tag = await client.send('POST', '/api/tags', { name: 'household' });
    await client.send('PUT', `/api/transactions/${shop}/tags`, { tagIds: [tag.id] });
    await createTransaction(client, { accountId: wallet, amount: '300', type: 'income' });
    await createTransaction(client, { accountId: wallet, amount: '25', day: firstOfLastMonth() });
    await client.send('POST', '/api/transfers', {
      fromAccountId: wallet,
      toAccountId: savings,
      fromAmount: '100',
      toAmount: '100',
      time: at(),
      note: null,
    });
  }));
});

/** Opens the dashboard as the seeded user. */
async function open(page: Page) {
  await page.context().addCookies(auth);
  await gotoHydrated(page, '/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

const widget = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

/** The figure (`dd`) after the term `name` in the Cash flow widget. */
const figure = (cashFlow: Locator, name: string) => cashFlow.locator(`dt:text-is("${name}") + dd`);

const monthRows = (page: Page) => page.getByRole('table', { name: 'Income and expenses by month' }).locator('tbody tr');

test('the four widgets show the month’s figures', async ({ page }) => {
  await open(page);
  await expect(widget(page, 'Net worth')).toContainText('USD 1,735.00');

  const cashFlow = widget(page, 'Cash flow');
  await expect(figure(cashFlow, 'Income')).toHaveText('+USD 300.00');
  await expect(figure(cashFlow, 'Expenses')).toHaveText('−USD 40.00');
  await expect(figure(cashFlow, 'Saved')).toHaveText('86.7%');
  await expect(cashFlow.getByText('vs previous month')).toBeVisible();
  await expect(monthRows(page)).toHaveCount(6);
  await expect(cashFlow.getByRole('radio', { name: '6 months' })).toHaveAttribute('data-state', 'on');

  const expenses = widget(page, 'Expenses structure');
  await expect(expenses).toContainText('USD 40.00');
  await expect(expenses.getByRole('row', { name: /Food & drinks\s*100%/ })).toBeVisible();

  const latest = widget(page, 'Latest transactions');
  await expect(latest.getByText('Most recent, all months')).toBeVisible();
  await expect(latest.getByRole('row', { name: /Corner shop/ })).toContainText('household');
  await expect(latest.getByRole('row', { name: /^Transfer/ })).toHaveCount(1);
});

test('12M is kept in the URL across a month switch and a reload', async ({ page }) => {
  await open(page);
  const cashFlow = widget(page, 'Cash flow');
  await cashFlow.getByRole('radio', { name: '12 months' }).click();
  await expect(page).toHaveURL(/months=12/);
  await expect(monthRows(page)).toHaveCount(12);
  await expect(cashFlow.getByRole('radio', { name: '12 months' })).toHaveAttribute('data-state', 'on');

  // Last month has the 25 expense, and a reload keeps 12M.
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/months=12/);
  await expect(widget(page, 'Expenses structure')).toContainText('USD 25.00');
  await page.reload();
  await expect(cashFlow.getByRole('radio', { name: '12 months' })).toHaveAttribute('data-state', 'on');
  await expect(monthRows(page)).toHaveCount(12);

  // The month before has nothing, but the net worth "Today" stays.
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/months=12/);
  await expect(page.getByText('No spending this month.')).toBeVisible();
  await expect(widget(page, 'Net worth')).toContainText('USD 1,735.00');
});

test('switching 6M and 12M keeps the page where it is, with the focus on the toggle', async ({ page }) => {
  // On a phone Cash flow is far down the page.
  await page.setViewportSize({ width: 375, height: 700 });
  await open(page);
  const toggle = widget(page, 'Cash flow').getByRole('radio', { name: '12 months' });
  await toggle.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => window.scrollY + document.getElementById('main')!.scrollTop);
  const before = { scroll: await scrolled(), top: (await toggle.boundingBox())!.y };
  expect(before.scroll, 'the page is scrolled down to Cash flow').toBeGreaterThan(0);

  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/months=12/);
  await expect(monthRows(page)).toHaveCount(12);
  expect(await scrolled()).toBe(before.scroll);
  expect((await toggle.boundingBox())!.y).toBe(before.top);
  await expect(toggle).toBeFocused();
  await expect(toggle).toBeInViewport();

  const six = widget(page, 'Cash flow').getByRole('radio', { name: '6 months' });
  await page.keyboard.press('ArrowLeft');
  await expect(six).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page).not.toHaveURL(/months=12/);
  await expect(monthRows(page)).toHaveCount(6);
  expect(await scrolled()).toBe(before.scroll);
  await expect(six).toBeInViewport();
});

test('the widget links open Transactions and the month on Analytics', async ({ page }) => {
  await open(page);
  await widget(page, 'Latest transactions').getByRole('link', { name: 'Open transactions' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();

  await page.goBack();
  await widget(page, 'Cash flow').getByRole('link', { name: 'Open analytics' }).click();
  await expect(page).toHaveURL(/\/analytics\?month=\d{4}-\d{2}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();
});

test('without an account the dashboard asks for one first', async ({ browser, context, page }) => {
  const { cookies } = await sharedUser(browser, (client) => setBaseCurrency(client));
  await context.clearCookies();
  await context.addCookies(cookies);
  await gotoHydrated(page, '/dashboard');
  await expect(page.getByText('Add an account first to see your dashboard.')).toBeVisible();
  await expect(page.locator('[data-widget]')).toHaveCount(0);
});
