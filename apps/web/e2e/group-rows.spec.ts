import { expect, test, type Page } from '@playwright/test';

import { api, at, categoryIds, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated, pressUntilFocused } from './helpers';

/**
 * Signs up in USD with the group "Trip": a Hotel expense of 100, a Museum expense of 20.50 and a transfer of 50, spread
 * over 1 to 4 March 2026. Coffee (5, newer) and Lunch (7, between the members) are in no group.
 */
async function seed(page: Page): Promise<{ groupId: string; hotelId: string; foodId: string }> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '1000');
  const savings = await createAccount(client, 'Savings', '0');
  const foodId = (await categoryIds(client))['Food & drinks']!;
  const add = (amount: string, note: string, day: string, categoryId?: string) =>
    createTransaction(client, { accountId: wallet, amount, note, day: `2026-03-${day}`, categoryId });
  await add('5', 'Coffee', '05');
  const hotelId = await add('100', 'Hotel', '04', foodId);
  await add('7', 'Lunch', '03');
  const museumId = await add('20.50', 'Museum', '02');
  await client.send('POST', '/api/transfers', {
    fromAccountId: wallet,
    toAccountId: savings,
    fromAmount: '50',
    toAmount: '50',
    time: at('2026-03-01'),
  });
  const { items } = await client.get<{ items: { id: string; transferId: string | null }[] }>('/api/transactions');
  const leg = items.find((item) => item.transferId)!;
  const { id: groupId } = await client.send('POST', '/api/transaction-groups', {
    name: 'Trip',
    transactionIds: [hotelId, museumId, leg.id],
  });
  return { groupId, hotelId, foodId };
}

const table = (page: Page) => page.getByRole('table', { name: 'Transactions' });
const rows = (page: Page) => table(page).locator('tbody').getByRole('row');
const groupLink = (page: Page) => table(page).getByRole('link', { name: 'Group: Trip' });
/** Only the group row says how many the group holds; a member's own row has the group's name as a badge. */
const groupRow = (page: Page) => rows(page).filter({ hasText: '3 transactions' });
const summary = (page: Page) => page.getByRole('group', { name: 'List summary' });

test('a group is one row at its newest member, with its count, dates and net', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');

  await expect(rows(page)).toHaveText([/Coffee/, /Trip/, /Lunch/]);
  const row = groupRow(page);
  await expect(row).toContainText('3 transactions');
  await expect(row).toContainText(/1 Mar 2026 – 4 Mar 2026/);
  await expect(row).toContainText(/−USD\s120\.50/);
  // The totals still count every transaction.
  await expect(summary(page)).toContainText('5 transactions');
  await expect(summary(page)).toContainText(/Expense\s*−USD\s132\.50/);
  await expect(summary(page)).toContainText(/Transfers\s*USD\s50\.00/);

  // A date range keeps the row, and its figures are still the whole group's.
  await gotoHydrated(page, '/transactions?from=2026-03-04');
  await expect(rows(page)).toHaveText([/Coffee/, /Trip/]);
  await expect(groupRow(page)).toContainText('3 transactions');
  await expect(groupRow(page)).toContainText(/−USD\s120\.50/);
});

test('the group row has no checkbox, and select all and the bulk bar leave it out', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');

  await expect(groupRow(page).getByRole('checkbox')).toHaveCount(0);
  const all = page.getByRole('checkbox', { name: 'Select all transactions on this page' });
  await all.check();
  await expect(all).toBeChecked();
  await expect(summary(page)).toContainText('2 transactions selected');
  await expect(summary(page)).toContainText(/Expense\s*−USD\s12\.00/);
  await expect(groupRow(page)).not.toHaveAttribute('data-state', 'selected');
});

test('Enter on the group row opens the group with every member', async ({ page }) => {
  const { groupId } = await seed(page);
  await gotoHydrated(page, '/transactions');

  await groupLink(page).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/transactions?groupId=${groupId}`);
  await expect(page.getByRole('button', { name: 'Remove filter: Group: Trip' })).toBeVisible();
  // Hotel, Museum and both legs of the transfer.
  await expect(rows(page)).toHaveText([/Hotel/, /Museum/, /Transfer/, /Transfer/]);
});

test('a click anywhere on the group row opens the group', async ({ page }) => {
  const { groupId } = await seed(page);
  await gotoHydrated(page, '/transactions');

  await groupRow(page).getByText('3 transactions').click();
  await expect(page).toHaveURL(`/transactions?groupId=${groupId}`);
  await expect(rows(page)).toHaveCount(4);
});

test('a filter other than the dates, and the trash, show every member', async ({ page }) => {
  const { hotelId, foodId } = await seed(page);

  await gotoHydrated(page, '/transactions?q=Hotel');
  await expect(rows(page)).toHaveText([/Hotel/]);
  await expect(groupRow(page)).toHaveCount(0);

  await gotoHydrated(page, `/transactions?categoryId=${foodId}`);
  await expect(rows(page)).toHaveText([/Hotel/]);
  await expect(groupRow(page)).toHaveCount(0);

  await api(page).send('POST', `/api/transactions/${hotelId}/trash`);
  await gotoHydrated(page, '/transactions?trashed=true');
  await expect(rows(page)).toHaveText([/Hotel/]);
  await expect(groupRow(page)).toHaveCount(0);
});

const latest = (page: Page) => page.getByRole('region', { name: 'Latest transactions', exact: true });
const latestRows = (page: Page) => latest(page).locator('tbody').getByRole('row');

test('Latest transactions shows the group as one line, which Enter follows to the group', async ({ page }) => {
  const { groupId } = await seed(page);
  await gotoHydrated(page, '/dashboard');

  // Coffee, the group where its newest member is, then Lunch: the three members and both transfer legs are one line.
  await expect(latestRows(page)).toHaveText([/Coffee/, /Trip/, /Lunch/]);
  const line = latestRows(page).nth(1);
  await expect(line).toContainText('3 transactions');
  await expect(line).toContainText(/1 Mar 2026 – 4 Mar 2026/);
  await expect(line).toContainText(/−USD\s120\.50/);

  const link = latest(page).getByRole('link', { name: 'Group: Trip' });
  await latest(page).getByRole('link', { name: 'Open transactions' }).focus();
  await pressUntilFocused(page, 'Tab', link);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(`/transactions?groupId=${groupId}`);
  await expect(rows(page)).toHaveText([/Hotel/, /Museum/, /Transfer/, /Transfer/]);
});

test("hidden amounts mask the group line's net, and a click anywhere on it opens the group on a narrow screen", async ({
  page,
}) => {
  const { groupId } = await seed(page);
  await gotoHydrated(page, '/dashboard');
  // The toggle is in the header on a wide screen; the choice holds when the screen narrows.
  await page.getByRole('button', { name: 'Hide amounts' }).click();
  const line = latestRows(page).filter({ hasText: '3 transactions' });
  await expect(line).toContainText('••••');
  await expect(line).not.toContainText('120.50');
  await page.getByRole('button', { name: 'Show amounts' }).click();
  await page.setViewportSize({ width: 320, height: 800 });

  await expect(line).toContainText(/−USD\s120\.50/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0,
  );

  await line.getByText('3 transactions').click();
  await expect(page).toHaveURL(`/transactions?groupId=${groupId}`);
});
