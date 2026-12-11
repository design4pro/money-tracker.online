import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated } from './helpers';

/** The dashboard's widgets before the Trackers widget, in their default order: a layout saved back then. */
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
];

const widget = (page: Page) => page.getByRole('region', { name: 'Trackers', exact: true });
const rows = (page: Page) => widget(page).getByRole('listitem');
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Customize dashboard' });
const shown = (page: Page) =>
  page.locator('[data-widget]').evaluateAll((els) => els.map((el) => el.getAttribute('data-widget')));

/** Signs up in USD with a Wallet and returns the API client and the account. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  return { client, accountId: await createAccount(client, 'Wallet', '1000') };
}

/** A hand-picked tracker holding one expense of `spent`. */
async function tracker(client: Api, accountId: string, name: string, spent: string, body: Record<string, unknown>) {
  const { id } = await client.send('POST', '/api/trackers', { name, autoAdd: false, categoryIds: [], ...body });
  const transactionId = await createTransaction(client, { accountId, amount: spent });
  await client.send('POST', `/api/trackers/${id}/add`, { transactionIds: [transactionId] });
  return id as string;
}

const limit = (amount: string) => ({ limit: { amount, currencyCode: 'USD' } });

test('lists trackers by the share of their limit used and links to the Trackers page', async ({ page }) => {
  const { client, accountId } = await seed(page);
  await tracker(client, accountId, 'Gifts', '75', {});
  await tracker(client, accountId, 'Winter', '90', { ...limit('100'), endDate: '2020-01-31' });
  await tracker(client, accountId, 'Trip', '130', limit('100'));
  await tracker(client, accountId, 'Books', '20', limit('100'));
  const archived = await tracker(client, accountId, 'Old', '99', limit('100'));
  await client.send('PATCH', `/api/trackers/${archived}`, { archived: true });
  await gotoHydrated(page, '/dashboard');

  await expect(rows(page)).toHaveText([/^Trip/, /^Books/, /^Gifts/, /^Winter/]);
  const trip = rows(page).filter({ hasText: 'Trip' });
  await expect(trip).toContainText('Over limit');
  await expect(trip).toContainText(/USD\s130\.00 of USD\s100\.00/);
  await expect(trip.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '130%');
  const gifts = rows(page).filter({ hasText: 'Gifts' });
  await expect(gifts).toContainText(/USD\s75\.00/);
  await expect(gifts.getByRole('progressbar')).toHaveCount(0);
  await expect(rows(page).filter({ hasText: 'Winter' }).getByText('Ended', { exact: true })).toBeVisible();

  const { violations } = await new AxeBuilder({ page })
    .include('[data-widget="trackers"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await page.getByRole('button', { name: 'Hide amounts' }).click();
  await expect(widget(page)).not.toContainText(/\d|Over limit/);
  await expect(trip.getByRole('progressbar')).toHaveAttribute('aria-valuetext', 'progress hidden');

  await widget(page).getByRole('link', { name: 'View all' }).click();
  await expect(page).toHaveURL(/\/trackers$/);
});

test('without trackers it links to creating one', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/dashboard');
  await expect(widget(page)).toContainText('No trackers to show.');
  await widget(page).getByRole('link', { name: 'Create a tracker' }).click();
  await expect(page.getByRole('button', { name: 'New tracker' })).toBeVisible();
});

test('a layout saved before it shows it at the end, and Customize turns it off and on', async ({ page }) => {
  const { client } = await seed(page);
  const saved = { order: ['budget', ...OLDER_ORDER.filter((id) => id !== 'budget')], hidden: ['goals'] };
  await client.send('PATCH', '/api/settings/preferences', { dashboardLayout: saved });
  await gotoHydrated(page, '/dashboard');
  // It follows the saved widgets, ahead of the widgets added after it.
  await expect.poll(async () => (await shown(page)).slice(-2)).toEqual(['trackers', 'assets-liabilities']);
  // Showing it writes nothing.
  expect((await client.get<{ dashboardLayout: unknown }>('/api/settings/preferences')).dashboardLayout).toEqual(saved);

  for (const on of [false, true]) {
    await page.getByRole('button', { name: 'Customize' }).click();
    await sheet(page).getByRole('switch', { name: 'Trackers' }).click();
    await sheet(page).getByRole('button', { name: 'Save' }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(widget(page)).toHaveCount(on ? 1 : 0);
  }
});
