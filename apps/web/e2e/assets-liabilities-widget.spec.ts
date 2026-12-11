import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated } from './helpers';

/** The dashboard's widgets before Assets and liabilities, in their default order: a layout saved back then. */
const OLDER_ORDER = [
  'net-worth',
  'latest-transactions',
  'cash-flow',
  'expenses-structure',
  'categories-watchlist',
  'recurring',
  'budget',
  'goals',
  'credit-utilization',
  'fire',
  'balance-trend',
  'trackers',
];

const widget = (page: Page) => page.getByRole('region', { name: 'Assets and liabilities', exact: true });
const rows = (page: Page, side: 'Assets' | 'Liabilities') =>
  widget(page)
    .getByRole('list', { name: `${side} by account type` })
    .getByRole('listitem');
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize dashboard' });
const shown = (page: Page) =>
  page.locator('[data-widget]').evaluateAll((els) => els.map((el) => el.getAttribute('data-widget')));

const account = (client: Api, name: string, category: string, balance: string) =>
  client.send('POST', '/api/accounts', {
    name,
    category,
    currencyCode: 'USD',
    initialBalance: balance,
    refInitialBalance: balance,
  });

/** Signs up in USD and returns the API client. */
async function signUp(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  return client;
}

test("shows today's assets and liabilities by account type, agrees with Net worth and hides with amounts", async ({
  page,
}) => {
  const client = await signUp(page);
  await account(client, 'Savings', 'saving', '600');
  await account(client, 'Bank', 'current-account', '200');
  // A current account below 0 is a liability, beside the same type's assets.
  await account(client, 'Overdrawn', 'current-account', '-50');
  await account(client, 'Car loan', 'loan', '-150');
  await gotoHydrated(page, '/dashboard');

  const figure = (term: string) => widget(page).locator('dl > div').filter({ hasText: term }).locator('dd');
  await expect(figure('Assets')).toHaveText(/^USD\s800\.00$/);
  await expect(figure('Liabilities')).toHaveText(/^−USD\s200\.00$/);
  await expect(figure('Net worth')).toHaveText(/^USD\s600\.00$/);
  const netWorth = page.getByRole('region', { name: 'Net worth', exact: true });
  await expect(netWorth.locator('[data-slot="money"]').first()).toHaveText(await figure('Net worth').innerText());
  await expect(rows(page, 'Assets')).toHaveText([
    /Savings\s*75%\s*USD\s600\.00/,
    /Current accounts\s*25%\s*USD\s200\.00/,
  ]);
  await expect(rows(page, 'Liabilities')).toHaveText([
    /Loans\s*75%\s*−USD\s150\.00/,
    /Current accounts\s*25%\s*−USD\s50\.00/,
  ]);
  const bar = widget(page).getByRole('img', { name: 'Assets 80%, liabilities 20%' });
  await expect(bar.locator('.recharts-bar-rectangle')).toHaveCount(2);

  const { violations } = await new AxeBuilder({ page })
    .include('[data-widget="assets-liabilities"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await page.getByRole('button', { name: 'Hide amounts' }).click();
  await expect(widget(page)).not.toContainText(/\d|USD/);
  await expect(widget(page).getByRole('img', { name: 'Split hidden' })).toBeVisible();

  await widget(page).getByRole('link', { name: 'Open net worth history' }).click();
  await expect(page).toHaveURL((url) => url.pathname === '/analytics/net-worth');
});

test('a layout saved before it shows it at the end, and Customize turns it off and on', async ({ page }) => {
  const client = await signUp(page);
  await account(client, 'Wallet', 'cash', '100');
  const saved = { order: ['budget', ...OLDER_ORDER.filter((id) => id !== 'budget')], hidden: ['goals'] };
  await client.send('PATCH', '/api/settings/preferences', { dashboardLayout: saved });
  await gotoHydrated(page, '/dashboard');
  await expect.poll(async () => (await shown(page)).at(-1)).toBe('assets-liabilities');
  // Showing it writes nothing.
  expect((await client.get<{ dashboardLayout: unknown }>('/api/settings/preferences')).dashboardLayout).toEqual(saved);

  for (const on of [false, true]) {
    await page.getByRole('button', { name: 'Customize' }).click();
    await sheet(page).getByRole('switch', { name: 'Assets and liabilities' }).click();
    await sheet(page).getByRole('button', { name: 'Save' }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(widget(page)).toHaveCount(on ? 1 : 0);
  }
});
