import { expect, test, type Locator, type Page } from '@playwright/test';

import { TRANSFER_MATCHES_PER_EXPENSE } from '@mt/shared';

import { localToday } from '../src/lib/local-date';
import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, openDialog, pressUntilFocused, rowAction } from './helpers';

/**
 * Signs up in USD with an expense "Sent" of 30 on Wallet and two incomes on Savings that could be its other leg
 * ("Arrived" of 30, "Almost" of 29), then opens Transactions.
 */
async function seed(page: Page): Promise<Api> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '1000');
  const savings = await createAccount(client, 'Savings', '0');
  await createTransaction(client, { accountId: wallet, amount: '30', note: 'Sent' });
  await createTransaction(client, { accountId: savings, amount: '29', type: 'income', note: 'Almost' });
  await createTransaction(client, { accountId: savings, amount: '30', type: 'income', note: 'Arrived' });
  await gotoHydrated(page, '/transactions');
  return client;
}

/** The incomes the API still offers for "Sent". */
async function offered(client: Api): Promise<string[]> {
  const { items } = await client.get<{ items: { id: string; note: string }[] }>('/api/transactions');
  const sent = items.find((item) => item.note === 'Sent')!;
  const found = await client.get<{ note: string }[]>(`/api/transfers/recommendations?transactionId=${sent.id}`);
  return found.map((candidate) => candidate.note);
}

const openSheet = (page: Page) =>
  openDialog(page, page.getByRole('button', { name: 'Find transfers' }), 'Find transfers');
const matches = (view: Locator) => view.getByRole('list', { name: 'Suggestions for Sent' }).getByRole('listitem');
const notATransfer = (view: Locator, note: string) =>
  view.getByRole('button', { name: new RegExp(`^Not a transfer: ${note}, Savings`) });
const status = (view: Locator, text: string) => view.getByRole('status').filter({ hasText: text });

/** Dismisses the match with `note` from the keyboard, and checks that focus lands on the confirmation. */
async function dismiss(page: Page, view: Locator, note: string): Promise<void> {
  await notATransfer(view, note).focus();
  await page.keyboard.press('Enter');
  await expect(notATransfer(view, note)).toHaveCount(0);
  await expect(status(view, 'Marked as not a transfer.')).toBeFocused();
}

/** Tabs to the newest toast's Undo, presses it, and checks that focus lands on the status line that says `outcome`. */
async function undo(page: Page, view: Locator, outcome = 'Match restored.'): Promise<void> {
  // The toaster's own shortcut, then Tab to the toast and its button.
  await page.keyboard.press('Alt+KeyT');
  await pressUntilFocused(page, 'Tab', view.getByRole('button', { name: 'Undo' }).first());
  await page.keyboard.press('Enter');
  await expect(status(view, outcome)).toBeFocused();
}

test('a match in the sheet is dismissed for good, and Undo brings it back, by keyboard', async ({ page }) => {
  const client = await seed(page);
  let sheet = await openSheet(page);
  await expect(matches(sheet)).toHaveText([/Arrived/, /Almost/]);

  await dismiss(page, sheet, 'Arrived');
  await expect(matches(sheet)).toHaveText([/Almost/]);
  expect(await offered(client)).toEqual(['Almost']);

  // Reopened, and after a reload, the match is still gone.
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  sheet = await openSheet(page);
  await expect(matches(sheet)).toHaveText([/Almost/]);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  sheet = await openSheet(page);
  await expect(matches(sheet)).toHaveText([/Almost/]);

  // The last match takes its expense with it.
  await dismiss(page, sheet, 'Almost');
  await expect(sheet.getByText(/No transfer suggestions in this range/)).toBeVisible();

  await undo(page, sheet);
  await expect(matches(sheet)).toHaveText([/Almost/]);
  expect(await offered(client)).toEqual(['Almost']);
  await expect(sheet).toBeVisible();
});

test('a candidate in the pair dialog is dismissed, and Undo brings it back, by keyboard', async ({ page }) => {
  const client = await seed(page);
  await rowAction(page, 'transaction Sent', 'Find transfer pair…');
  const dialog = page.getByRole('dialog', { name: 'Find transfer pair' });
  const candidates = dialog.getByRole('list', { name: 'Transfer suggestions' }).getByRole('listitem');
  await expect(candidates).toHaveText([/Arrived/, /Almost/]);

  await dismiss(page, dialog, 'Arrived');
  await expect(candidates).toHaveText([/Almost/]);
  expect(await offered(client)).toEqual(['Almost']);
  await undo(page, dialog);
  await expect(candidates).toHaveText([/Arrived/, /Almost/]);
  expect(await offered(client)).toEqual(['Arrived', 'Almost']);

  await dismiss(page, dialog, 'Arrived');
  await dismiss(page, dialog, 'Almost');
  await expect(dialog.getByText(/No transfer suggestions/)).toBeVisible();
  expect(await offered(client)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'More actions for transaction Sent' })).toBeFocused();
  await rowAction(page, 'transaction Sent', 'Find transfer pair…');
  await expect(dialog.getByText(/No transfer suggestions/)).toBeVisible();
});

test('Undo works with a pointer, and a refused dismissal or Undo says why', async ({ page }) => {
  const client = await seed(page);
  const sheet = await openSheet(page);

  await page.route('**/api/transfers/suggestions/dismissals', (route) => route.abort());
  await notATransfer(sheet, 'Arrived').click();
  await expect(sheet.getByRole('alert')).toBeVisible();
  await expect(matches(sheet)).toHaveCount(2);
  await page.unroute('**/api/transfers/suggestions/dismissals');

  await notATransfer(sheet, 'Arrived').click();
  await expect(matches(sheet)).toHaveCount(1);
  await page.route('**/api/transfers/suggestions/dismissals', (route) => route.abort());
  await sheet.getByRole('button', { name: 'Undo' }).click();
  await expect(status(sheet, 'Could not undo.')).toBeFocused();
  await expect(matches(sheet)).toHaveCount(1);
  // Refused again from the keyboard, focus comes back to the status line.
  await undo(page, sheet, 'Could not undo.');
  await expect(matches(sheet)).toHaveCount(1);
  await page.unroute('**/api/transfers/suggestions/dismissals');

  // The failure offers Undo again.
  await sheet.getByRole('button', { name: 'Undo' }).first().click();
  await expect(matches(sheet)).toHaveCount(2);
  await expect(sheet).toBeVisible();
  expect(await offered(client)).toEqual(['Arrived', 'Almost']);
});

test('an expense with more matches than are listed stays, with the next one, and the count stays right', async ({
  page,
}) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '100000');
  const savings = await createAccount(client, 'Savings', '0');
  const yesterday = new Date(Date.parse(localToday()) - 86_400_000).toISOString().slice(0, 10);
  // A page of other expenses, each amount too far from the others to match anything but its own income.
  for (let i = 0; i < 20; i++) {
    const amount = Math.round(100 * 1.25 ** i).toString();
    await createTransaction(client, { accountId: wallet, amount, day: yesterday });
    await createTransaction(client, { accountId: savings, amount, type: 'income', day: yesterday });
  }
  // The newest expense, with one more income that fits it than the API lists at a time.
  await createTransaction(client, { accountId: wallet, amount: '7', note: 'Sent', day: localToday() });
  for (let i = 0; i <= TRANSFER_MATCHES_PER_EXPENSE; i++) {
    await createTransaction(client, { accountId: savings, amount: '7', type: 'income', day: localToday() });
  }
  await gotoHydrated(page, '/transactions');
  const sheet = await openSheet(page);
  const expenses = sheet.getByRole('list', { name: 'Suggested transfers' }).locator(':scope > li');
  await expect(expenses).toHaveCount(20);
  await expect(matches(sheet)).toHaveCount(TRANSFER_MATCHES_PER_EXPENSE);

  // Every listed match is dismissed in turn; the last one makes way for the match that was left out.
  for (let left = TRANSFER_MATCHES_PER_EXPENSE - 1; left >= 0; left--) {
    await matches(sheet)
      .first()
      .getByRole('button', { name: /^Not a transfer/ })
      .click();
    await expect(matches(sheet)).toHaveCount(left || 1);
  }

  const loadMore = sheet.getByRole('button', { name: 'Load more' });
  await loadMore.click();
  await expect(expenses).toHaveCount(21);
  await expect(loadMore).toHaveCount(0);
});

test('Undo while the next page is loading leaves the count right', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '100000');
  const savings = await createAccount(client, 'Savings', '0');
  // One expense more than a page holds, each amount too far from the others to match anything but its own income.
  for (let i = 0; i < 21; i++) {
    const amount = Math.round(100 * 1.25 ** i).toString();
    await createTransaction(client, { accountId: wallet, amount });
    await createTransaction(client, { accountId: savings, amount, type: 'income' });
  }
  await gotoHydrated(page, '/transactions');
  const sheet = await openSheet(page);
  const expenses = sheet.getByRole('list', { name: 'Suggested transfers' }).locator(':scope > li');
  const loadMore = sheet.getByRole('button', { name: 'Load more' });
  await expect(expenses).toHaveCount(20);

  await sheet
    .getByRole('button', { name: /^Not a transfer/ })
    .first()
    .click();
  await expect(expenses).toHaveCount(19);

  // The next page is held back until after Undo is pressed.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/transfers/suggestions?*', async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest('**/api/transfers/suggestions?*');
  await loadMore.click();
  await asked;
  const undone = page.waitForResponse((response) => response.request().method() === 'DELETE');
  await sheet.getByRole('button', { name: 'Undo' }).click();
  // Time for an Undo that does not wait for the page to reach the server first.
  await Promise.race([undone, page.waitForTimeout(1000)]);
  release();
  await undone;

  await expect(expenses).toHaveCount(21);
  await expect(loadMore).toHaveCount(0);
});
