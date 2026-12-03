import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated, navigateTo, openNewTransaction, submitTransaction } from './helpers';

/** Signs up through the API, optionally with a Wallet of 250, and opens a page of the app. */
async function signedIn(page: Page, path: string, { wallet = false } = {}): Promise<void> {
  await signUpByApi(page);
  if (wallet) await createAccount(api(page), 'Wallet', '250');
  await gotoHydrated(page, path);
}

test('the sidebar lists accounts with their balances and opens their transactions', async ({ page }) => {
  await signedIn(page, '/accounts', { wallet: true });

  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toContainText('250.00');
  await accounts.getByRole('link', { name: /Wallet/ }).click();
  await expect(page).toHaveURL(/\/transactions\?accountId=/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
});

test('on a narrow screen the menu opens and closes with the navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signedIn(page, '/accounts');

  const menu = page.getByRole('button', { name: 'Toggle Sidebar' });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await menu.click();
  await page.getByRole('navigation', { name: 'User' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
});

test('Ctrl+K opens a search that jumps to a page', async ({ page }) => {
  await signedIn(page, '/accounts');
  const dialog = page.getByRole('dialog', { name: 'Search' });
  // The shortcut's listener is attached in an effect that can run just after hydration, so the press is retried.
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press('Control+k');
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await dialog.getByRole('combobox', { name: 'Search pages and accounts' }).fill('budg');
  await expect(dialog.getByRole('option')).toHaveText(['Go to Budget']);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('on a narrow screen the bottom bar links to the main pages', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signedIn(page, '/accounts');
  await page.getByRole('navigation', { name: 'Quick links' }).getByRole('link', { name: 'Planning' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
});

test('New transaction opens from any page and the dialog closes after saving', async ({ page }) => {
  await signedIn(page, '/dashboard', { wallet: true });

  const dialog = await openNewTransaction(page);
  await expect(dialog.getByLabel('Amount')).toBeFocused();
  await dialog.getByLabel('Amount').fill('7');
  await dialog.getByLabel('Note', { exact: true }).fill('Bus ticket');
  await submitTransaction(dialog);

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Bus ticket/ })).toBeVisible();
});
