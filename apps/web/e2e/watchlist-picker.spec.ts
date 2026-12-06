import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated } from './helpers';

/**
 * A fresh user per test, because saving a choice writes the user's preferences. The user has USD as base currency
 * and this month's spending in Food & drinks (90), Transport (40) and Health (30), so the top categories are those
 * three in that order.
 */
test.beforeEach(async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  const accountId = await createAccount(client, 'Wallet', '5000');
  const id = await categoryIds(client);
  for (const [name, amount] of [
    ['Food & drinks', '90'],
    ['Transport', '40'],
    ['Health', '30'],
  ] as const) {
    await createTransaction(client, { accountId, amount, categoryId: id[name] });
  }
  await gotoHydrated(page, '/dashboard');
});

const watchlist = (page: Page) => page.locator('[data-widget="categories-watchlist"]');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Choose categories' });
const rows = (page: Page) =>
  watchlist(page).getByRole('table', { name: 'Watched categories by month' }).getByRole('rowheader');

const open = async (page: Page) => {
  await watchlist(page).getByRole('button', { name: 'Choose categories' }).click();
  await expect(dialog(page)).toBeVisible();
};

test('opens with the top categories ticked and Save disabled', async ({ page }) => {
  await open(page);
  const picker = dialog(page);
  for (const name of ['Food & drinks', 'Transport', 'Health']) {
    await expect(picker.getByRole('checkbox', { name, exact: true })).toBeChecked();
  }
  await expect(picker.getByRole('checkbox', { name: 'Entertainment', exact: true })).not.toBeChecked();
  await expect(picker).toContainText('3 of 20 selected');
  await expect(picker.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expect(picker.getByRole('button', { name: 'Reset to top categories' })).toHaveCount(0);
});

test('unticking every category keeps Save disabled and says why', async ({ page }) => {
  await open(page);
  const picker = dialog(page);
  for (const name of ['Food & drinks', 'Transport', 'Health']) {
    await picker.getByRole('checkbox', { name, exact: true }).click();
  }
  await expect(picker).toContainText('0 of 20 selected');
  await expect(picker).toContainText('Choose at least one category to save.');
  await expect(picker.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('saves a choice, shows it after the reload and on a new page load, and Reset brings the top back', async ({
  page,
}) => {
  await open(page);
  const picker = dialog(page);
  for (const name of ['Food & drinks', 'Transport', 'Health']) {
    await picker.getByRole('checkbox', { name, exact: true }).click();
  }
  await picker.getByRole('checkbox', { name: 'Entertainment', exact: true }).click();
  await picker.getByRole('checkbox', { name: 'Groceries', exact: true }).click();
  await picker.getByRole('button', { name: 'Save' }).click();
  await expect(picker).toBeHidden();

  await expect(watchlist(page)).toContainText('Watched categories, last 6 months');
  // Stored in the picker's tree order, which is the order of the categories list.
  await expect(rows(page)).toHaveText(['Entertainment', 'Food & drinks / Groceries']);

  await gotoHydrated(page, '/dashboard');
  await expect(watchlist(page)).toContainText('Watched categories, last 6 months');
  await expect(rows(page)).toHaveText(['Entertainment', 'Food & drinks / Groceries']);

  await open(page);
  await expect(dialog(page).getByRole('checkbox', { name: 'Groceries', exact: true })).toBeChecked();
  await dialog(page).getByRole('button', { name: 'Reset to top categories' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(watchlist(page)).toContainText('Top categories, last 6 months');
  await expect(rows(page)).toHaveText(['Food & drinks', 'Transport', 'Health']);

  await open(page);
  await expect(dialog(page).getByRole('button', { name: 'Reset to top categories' })).toHaveCount(0);
});

test('a failed save shows a message and keeps the dialog and its ticks', async ({ page }) => {
  await page.route('**/api/settings/preferences', (route) =>
    route.request().method() === 'PATCH'
      ? route.fulfill({ status: 500, json: { error: 'internal_error' } })
      : route.fallback(),
  );
  await open(page);
  const picker = dialog(page);
  await picker.getByRole('checkbox', { name: 'Health', exact: true }).click();
  await picker.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText('Could not save the watched categories. Try again.')).toBeVisible();
  await expect(picker).toBeVisible();
  await expect(picker.getByRole('checkbox', { name: 'Health', exact: true })).not.toBeChecked();
  await expect(picker.getByRole('checkbox', { name: 'Food & drinks', exact: true })).toBeChecked();
  await expect(picker.getByRole('button', { name: 'Save' })).toBeEnabled();
});

test('stops at 20 categories', async ({ page }) => {
  const client = api(page);
  for (let i = 0; i < 20; i++) await client.send('POST', '/api/categories', { name: `Extra ${i}`, color: '#336699' });
  await gotoHydrated(page, '/dashboard');
  await open(page);
  const picker = dialog(page);
  for (let i = 0; i < 17; i++) await picker.getByRole('checkbox', { name: `Extra ${i}`, exact: true }).click();
  await expect(picker).toContainText('20 of 20 selected');
  await expect(picker).toContainText('Limit reached: 20 categories.');
  await expect(picker.getByRole('checkbox', { name: 'Extra 17', exact: true })).toBeDisabled();
});

test('works with Hide amounts on, and the widget amounts stay hidden', async ({ page }) => {
  await page.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Hide amounts' }).click();
  await expect(watchlist(page)).not.toContainText(/[A-Z]{3}\s\d/);
  await open(page);
  const picker = dialog(page);
  await picker.getByRole('checkbox', { name: 'Health', exact: true }).click();
  await picker.getByRole('button', { name: 'Save' }).click();
  await expect(picker).toBeHidden();
  await expect(rows(page)).toHaveText(['Food & drinks', 'Transport']);
  await expect(watchlist(page)).not.toContainText(/[A-Z]{3}\s\d/);
});

test('the open dialog has no WCAG 2.2 AA violations', async ({ page }) => {
  await open(page);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([]);
});
