import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

async function addAccount(page: import('@playwright/test').Page, name: string) {
  await navigateTo(page, 'Accounts');
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Opening balance').fill('250');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
}

test('the sidebar lists accounts with their balances and opens their transactions', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet');

  const accounts = page.getByRole('navigation', { name: 'Accounts' });
  await expect(accounts.getByRole('link', { name: /Wallet/ })).toContainText('250.00');
  await accounts.getByRole('link', { name: /Wallet/ }).click();
  await expect(page).toHaveURL(/\/transactions\?accountId=/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
});

test('on a narrow screen the menu opens and closes with the navigation', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);

  const menu = page.getByRole('button', { name: 'Menu' });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
});

test('Ctrl+K opens a search that jumps to a page', async ({ page }) => {
  await signUp(page);
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Search' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Search pages and accounts').fill('budg');
  await expect(dialog.getByRole('status')).toHaveText('1 results');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
  await expect(dialog).toBeHidden();
});

test('on a narrow screen the bottom bar links to the main pages', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await page.getByRole('navigation', { name: 'Quick links' }).getByRole('link', { name: 'Budget' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
});
