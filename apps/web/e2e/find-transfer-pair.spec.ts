import { expect, test, type Locator, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, rowAction } from './helpers';

/**
 * Signs up in USD with an expense "Sent" of 30 on Wallet, two incomes on Savings that could be its other leg
 * ("Arrived" of 30, "Almost" of 29) and an expense "Lonely" of 500 that nothing matches, then opens Transactions.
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
  await createTransaction(client, { accountId: wallet, amount: '500', note: 'Lonely' });
  await gotoHydrated(page, '/transactions');
  return client;
}

/** Presses `key` until `target` has focus, and fails if it never gets there. */
async function pressUntilFocused(page: Page, key: string, target: Locator): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Find transfer pair' });

test('a row’s pair is found and linked as a transfer, by keyboard', async ({ page }) => {
  const client = await seed(page);

  await page.getByRole('button', { name: 'More actions for transaction Sent' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await pressUntilFocused(page, 'ArrowDown', page.getByRole('menuitem', { name: 'Find transfer pair…' }));
  await page.keyboard.press('Enter');

  const dialog = dialogOf(page);
  const candidates = dialog.getByRole('list', { name: 'Possible pairs' }).getByRole('listitem');
  // The closest amount comes first, as the API orders them.
  await expect(candidates).toHaveText([/Arrived.*Savings.*\+USD\s30\.00/, /Almost.*Savings.*\+USD\s29\.00/]);

  await pressUntilFocused(page, 'Tab', dialog.getByRole('button', { name: /^Link Arrived, Savings/ }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('status').filter({ hasText: 'Linked as a transfer.' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Sent Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Arrived Savings \+USD\s30\.00/ })).toBeVisible();
  // The row the dialog was opened from has changed, so focus goes to the page's heading rather than nowhere.
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeFocused();
  const { items } = await client.get<{ items: { note: string; transferId: string | null }[] }>('/api/transactions');
  const linked = items.filter((item) => item.transferId);
  expect(linked.map((item) => item.note).sort()).toEqual(['Arrived', 'Sent']);

  // A transfer row has no "Find transfer pair…".
  await page
    .getByRole('button', { name: /^More actions for transfer Sent/ })
    .first()
    .click();
  await expect(page.getByRole('menuitem', { name: 'Unlink' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Find transfer pair…' })).toHaveCount(0);
});

test('a row with no candidate says so, and Escape gives focus back to the row', async ({ page }) => {
  await seed(page);

  await rowAction(page, 'transaction Lonely', 'Find transfer pair…');
  const dialog = dialogOf(page);
  await expect(dialog.getByText('No matching transaction found.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'More actions for transaction Lonely' })).toBeFocused();
});

test('a failed request shows an error, and a refused link shows why', async ({ page }) => {
  const client = await seed(page);

  await page.route('**/api/transfers/recommendations*', (route) => route.abort());
  await rowAction(page, 'transaction Sent', 'Find transfer pair…');
  const dialog = dialogOf(page);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.unroute('**/api/transfers/recommendations*');

  await rowAction(page, 'transaction Sent', 'Find transfer pair…');
  const link = dialog.getByRole('button', { name: /^Link Arrived/ });
  await expect(link).toBeVisible();
  // The candidate is trashed behind the open dialog, so the link is refused.
  const { items } = await client.get<{ items: { id: string; note: string }[] }>('/api/transactions');
  await client.send('POST', `/api/transactions/${items.find((item) => item.note === 'Arrived')!.id}/trash`);
  await link.click();
  await expect(dialog.getByRole('alert')).toContainText(/trash/i);
  await expect(dialog).toBeVisible();
});
