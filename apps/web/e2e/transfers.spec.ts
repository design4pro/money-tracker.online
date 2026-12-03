import { expect, test } from '@playwright/test';

import { addAccount, navigateTo, openDialog, rowAction, signUp } from './helpers';

test('a transfer moves money between accounts and is trashed and restored as a pair', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');
  await addAccount(page, 'Savings', '0');

  await navigateTo(page, 'Transactions');
  const dialog = await openDialog(
    page,
    page.getByRole('button', { name: 'Transfer', exact: true }),
    'Transfer between accounts',
  );
  await expect(dialog.getByLabel('From account')).toBeFocused();
  await dialog.getByLabel('From account').selectOption({ label: 'Wallet (USD)' });
  await dialog.getByLabel('To account').selectOption({ label: 'Savings (USD)' });
  await dialog.getByLabel('Amount sent').fill('30');
  await dialog.getByLabel('Transfer note').fill('Rainy day');
  await dialog.getByRole('button', { name: 'Transfer', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Each leg shows the "Transfer" label, its own account and a signed amount: out of Wallet, into Savings.
  await expect(page.getByRole('row', { name: /Transfer Rainy day Wallet −USD\s30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Transfer Rainy day Savings \+USD\s30\.00/ })).toBeVisible();
  // A transfer leg has no Edit button, no Edit item in its menu and no bulk checkbox.
  await expect(page.getByRole('button', { name: /Edit transaction Rainy day/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'More actions for transaction Rainy day' }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Move to trash' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox', { name: /Select transaction Rainy day/ })).toHaveCount(0);

  await rowAction(page, 'transaction Rainy day', 'Move to trash');
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByRole('link', { name: 'Show trash' }).click();
  await page.getByRole('button', { name: 'Restore transaction Rainy day' }).first().click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s70\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Savings.*USD\s30\.00/ })).toBeVisible();
});
