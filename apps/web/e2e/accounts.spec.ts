import { expect, test } from '@playwright/test';

import { addAccount, navigateTo, openDialog, rowAction, signUp } from './helpers';

test('an account is renamed, adjusted, archived and deleted only while it has no transactions', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');
  await addAccount(page, 'Empty', '0');

  // A dialog opened with the keyboard from a row menu gives focus back to that row's "…" button.
  const more = page.getByRole('button', { name: 'More actions for account Empty' });
  const editEmpty = page.getByRole('dialog', { name: 'Edit account Empty' });
  await expect(async () => {
    await more.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).focus({ timeout: 2_000 });
    await page.keyboard.press('Enter');
    await expect(editEmpty).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(editEmpty).toBeHidden();
  await expect(more).toBeFocused();

  await rowAction(page, 'account Wallet', 'Edit');
  const dialog = page.getByRole('dialog', { name: 'Edit account Wallet' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Name').fill('Cash wallet');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Cash wallet.*USD\s100\.00/ })).toBeVisible();

  await rowAction(page, 'account Cash wallet', 'Adjust balance');
  await page.getByRole('dialog').getByLabel('New balance').fill('80.5');
  await page.getByRole('dialog').getByRole('button', { name: 'Adjust balance', exact: true }).click();
  await expect(page.getByRole('row', { name: /Cash wallet.*USD\s80\.50/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Balance adjustment.*−USD\s19\.50/ })).toBeVisible();
  await navigateTo(page, 'Accounts');

  await rowAction(page, 'account Cash wallet', 'Archive');
  await expect(page.getByRole('row', { name: /Cash wallet.*Archived/ })).toBeVisible();
  await rowAction(page, 'account Cash wallet', 'Unarchive');
  await expect(page.getByRole('row', { name: /Cash wallet.*Active/ })).toBeVisible();

  await rowAction(page, 'account Cash wallet', 'Delete');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete account', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Archive it instead');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await rowAction(page, 'account Empty', 'Delete');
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
  const dialog = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  const options = dialog.getByLabel('Currency').getByRole('option');
  await expect(options).toHaveText([/^EUR - /, /^PLN - /]);
});
