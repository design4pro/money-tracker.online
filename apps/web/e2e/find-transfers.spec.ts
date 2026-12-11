import { expect, test, type Page } from '@playwright/test';

import { localToday } from '../src/lib/local-date';
import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, openDialog, pressUntilFocused } from './helpers';

/** Counted back from the local day, where the sheet's default range ends. */
const daysAgo = (days: number) => new Date(Date.parse(localToday()) - days * 86_400_000).toISOString().slice(0, 10);

/** Signs up in USD with the accounts Wallet and Savings. */
async function seed(page: Page): Promise<{ client: Api; wallet: string; savings: string }> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '1000');
  const savings = await createAccount(client, 'Savings', '0');
  return { client, wallet, savings };
}

/** An expense on Wallet and an income on Savings of the same amount and day. */
async function createPair(
  { client, wallet, savings }: Awaited<ReturnType<typeof seed>>,
  { amount, out, into, day = daysAgo(0) }: { amount: string; out: string; into: string; day?: string },
) {
  await createTransaction(client, { accountId: wallet, amount, note: out, day });
  await createTransaction(client, { accountId: savings, amount, type: 'income', note: into, day });
}

const sheetOf = (page: Page) => page.getByRole('dialog', { name: 'Find transfers' });
const opener = (page: Page) => page.getByRole('button', { name: 'Find transfers' });
const suggestions = (page: Page) =>
  sheetOf(page).getByRole('list', { name: 'Suggested transfers' }).locator(':scope > li');
const open = (page: Page) => openDialog(page, opener(page), 'Find transfers');

test('suggestions of a chosen range are listed and linked, by keyboard', async ({ page }) => {
  const user = await seed(page);
  await createPair(user, { amount: '30', out: 'Sent', into: 'Arrived' });
  await createPair(user, { amount: '500', out: 'Old sent', into: 'Old arrived', day: daysAgo(200) });
  await gotoHydrated(page, '/transactions');

  await opener(page).focus();
  await page.keyboard.press('Enter');
  const sheet = sheetOf(page);
  // The last 90 days by default, so the old pair is not there.
  await expect(sheet.getByLabel('From date')).toHaveValue(daysAgo(89));
  await expect(sheet.getByLabel('To date')).toHaveValue(daysAgo(0));
  await expect(suggestions(page)).toHaveText([/Sent.*Wallet.*−USD\s30\.00.*Arrived.*Savings.*\+USD\s30\.00.*100%/]);

  const from = sheet.getByLabel('From date');
  await pressUntilFocused(page, 'Shift+Tab', sheet.getByRole('button', { name: 'Close' }));
  await pressUntilFocused(page, 'Tab', from);
  // Chromium's date field takes month, day and year in turn.
  const [year, month, day] = daysAgo(300).split('-');
  await page.keyboard.type(`${month}${day}${year}`);
  await expect(from).toHaveValue(daysAgo(300));
  // Tab walks the parts of a date field without moving focus off it, so it is pressed until the button has focus.
  const show = sheet.getByRole('button', { name: 'Show suggestions' });
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(show).toBeFocused({ timeout: 100 });
  }).toPass({ intervals: [0] });
  await page.keyboard.press('Enter');
  await expect(suggestions(page)).toHaveText([/Sent.*Arrived/, /Old sent.*Old arrived/]);

  await pressUntilFocused(
    page,
    'Tab',
    sheet.getByRole('button', { name: /^Link Arrived, Savings.*with Sent, Wallet/ }),
  );
  await page.keyboard.press('Enter');
  await expect(suggestions(page)).toHaveText([/Old sent.*Old arrived/]);
  // The button that had focus is gone, so focus goes to the confirmation.
  await expect(sheet.getByRole('status').filter({ hasText: 'Linked as a transfer.' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(opener(page)).toBeFocused();
  await expect(page.getByRole('row', { name: /Transfer Sent Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Arrived Savings \+USD\s30\.00/ })).toBeVisible();
  const { items } = await user.client.get<{ items: { note: string; transferId: string | null }[] }>(
    '/api/transactions',
  );
  expect(
    items
      .filter((item) => item.transferId)
      .map((item) => item.note)
      .sort(),
  ).toEqual(['Arrived', 'Sent']);
});

test('more expenses load by paging, and a linked income leaves every other suggestion', async ({ page }) => {
  const { client, wallet, savings } = await seed(page);
  for (let n = 1; n <= 21; n++) {
    await createTransaction(client, { accountId: wallet, amount: '30', note: `Sent ${n}`, day: daysAgo(0) });
  }
  const income = { accountId: savings, type: 'income', day: daysAgo(0) } as const;
  await createTransaction(client, { ...income, amount: '29', note: 'Almost' });
  await createTransaction(client, { ...income, amount: '30', note: 'Arrived' });
  await gotoHydrated(page, '/transactions');
  const sheet = await open(page);

  await expect(suggestions(page)).toHaveCount(20);
  await sheet.getByRole('button', { name: 'Load more' }).click();
  await expect(suggestions(page)).toHaveCount(21);
  await expect(sheet.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: /^Link Arrived/ })).toHaveCount(21);

  await sheet
    .getByRole('button', { name: /^Link Arrived/ })
    .first()
    .click();
  await expect(suggestions(page)).toHaveCount(20);
  await expect(sheet.getByRole('button', { name: /^Link Arrived/ })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: /^Link Almost/ })).toHaveCount(20);

  // The one match left under each expense: linking it empties the list.
  await sheet
    .getByRole('button', { name: /^Link Almost/ })
    .first()
    .click();
  await expect(sheet.getByText(/No transfer suggestions in this range/)).toBeVisible();
});

test('a range with nothing says so, and one over 366 days shows why it is refused', async ({ page }) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');
  const sheet = await open(page);
  await expect(sheet.getByText(/No transfer suggestions in this range/)).toBeVisible();

  await sheet.getByLabel('From date').fill(daysAgo(400));
  await sheet.getByRole('button', { name: 'Show suggestions' }).click();
  await expect(sheet.getByRole('alert')).toContainText('at most 366 days');
});

test('a failed request shows an error, a refused link shows why, and hidden amounts stay hidden', async ({ page }) => {
  const user = await seed(page);
  await createPair(user, { amount: '30', out: 'Sent', into: 'Arrived' });
  await gotoHydrated(page, '/transactions');
  await page.getByRole('button', { name: 'Hide amounts' }).click();

  await page.route('**/api/transfers/suggestions*', (route) => route.abort());
  const sheet = await open(page);
  await expect(sheet.getByRole('alert')).toBeVisible();
  await page.unroute('**/api/transfers/suggestions*');
  // The same range can be asked for again.
  await sheet.getByRole('button', { name: 'Show suggestions' }).click();
  const link = sheet.getByRole('button', { name: /^Link Arrived/ });
  await expect(link).toBeVisible();
  await expect(suggestions(page)).toHaveText([/Sent.*amount hidden.*Arrived.*amount hidden/]);
  await expect(suggestions(page).first()).not.toContainText('30.00');

  // The income is trashed behind the open sheet, so the link is refused.
  const { items } = await user.client.get<{ items: { id: string; note: string }[] }>('/api/transactions');
  await user.client.send('POST', `/api/transactions/${items.find((item) => item.note === 'Arrived')!.id}/trash`);
  await link.click();
  await expect(sheet.getByRole('alert')).toContainText(/trash/i);
  await expect(suggestions(page)).toHaveCount(1);
});

test('a link that empties the loaded page brings up the expenses not yet loaded', async ({ page }) => {
  const user = await seed(page);
  await createPair(user, { amount: '500', out: 'Older sent', into: 'Older arrived', day: daysAgo(30) });
  // A full page of newer expenses whose only match is the one income.
  for (let n = 1; n <= 20; n++) {
    await createTransaction(user.client, { accountId: user.wallet, amount: '30', note: `Sent ${n}`, day: daysAgo(0) });
  }
  await createTransaction(user.client, {
    accountId: user.savings,
    amount: '30',
    type: 'income',
    note: 'Arrived',
    day: daysAgo(0),
  });
  await gotoHydrated(page, '/transactions');
  const sheet = await open(page);
  await expect(suggestions(page)).toHaveCount(20);

  await sheet
    .getByRole('button', { name: /^Link Arrived/ })
    .first()
    .click();
  await expect(suggestions(page)).toHaveText([/Older sent.*Older arrived/]);
});
