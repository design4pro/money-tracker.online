import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

async function addAccount(page: import('@playwright/test').Page, name: string, balance: string) {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Opening balance').fill(balance);
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
}

test('an account is renamed, adjusted, archived and deleted only while it has no transactions', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');
  await addAccount(page, 'Empty', '0');

  await page.getByRole('button', { name: 'Edit account Wallet' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit account Wallet' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Name').fill('Cash wallet');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Cash wallet.*\$100\.00/ })).toBeVisible();

  await page.getByRole('button', { name: 'Adjust balance account Cash wallet' }).click();
  await page.getByRole('dialog').getByLabel('New balance').fill('80.5');
  await page.getByRole('dialog').getByRole('button', { name: 'Adjust balance', exact: true }).click();
  await expect(page.getByRole('row', { name: /Cash wallet.*\$80\.50/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Balance adjustment.*-\$19\.50/ })).toBeVisible();
  await navigateTo(page, 'Accounts');

  await page.getByRole('button', { name: 'Archive account Cash wallet' }).click();
  await expect(page.getByRole('row', { name: /Cash wallet.*Archived/ })).toBeVisible();
  await page.getByRole('button', { name: 'Unarchive account Cash wallet' }).click();
  await expect(page.getByRole('row', { name: /Cash wallet.*Active/ })).toBeVisible();

  await page.getByRole('button', { name: 'Delete account Cash wallet' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Archive it instead');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('button', { name: 'Delete account Empty' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('row', { name: /Empty/ })).toHaveCount(0);
});

test('chosen currencies narrow the list offered for a new account', async ({ page }) => {
  await signUp(page);
  await navigateTo(page, 'Settings');
  await page.getByRole('checkbox', { name: /^PLN - / }).check();
  await page.getByRole('checkbox', { name: /^EUR - / }).check();
  await page.getByRole('button', { name: 'Save currencies' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Currencies saved.' })).toBeVisible();

  await navigateTo(page, 'Accounts');
  const options = page.getByLabel('Currency').getByRole('option');
  await expect(options).toHaveText([/^EUR - /, /^PLN - /]);
});
