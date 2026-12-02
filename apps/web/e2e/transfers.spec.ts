import { expect, test } from '@playwright/test';

import { navigateTo, signUp } from './helpers';

test('a transfer moves money between accounts and is trashed and restored as a pair', async ({ page }) => {
  await signUp(page);
  for (const [name, balance] of [
    ['Wallet', '100'],
    ['Savings', '0'],
  ] as const) {
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Opening balance').fill(balance);
    await page.getByRole('button', { name: 'Add account' }).click();
    await expect(page.getByRole('row', { name })).toBeVisible();
  }

  await navigateTo(page, 'Transactions');
  await page.getByRole('button', { name: 'Transfer between accounts' }).click();
  await expect(page.getByLabel('From account')).toBeFocused();
  await page.getByLabel('From account').selectOption({ label: 'Wallet (USD)' });
  await page.getByLabel('To account').selectOption({ label: 'Savings (USD)' });
  await page.getByLabel('Amount sent').fill('30');
  await page.getByLabel('Transfer note').fill('Rainy day');
  await page.getByRole('button', { name: 'Transfer', exact: true }).click();

  await expect(page.getByRole('row', { name: /Wallet.*Transfer Rainy day.*-\$30\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Savings.*Transfer Rainy day.*\$30\.00/ })).toBeVisible();
  // A transfer leg has no Edit button and no bulk checkbox.
  await expect(page.getByRole('button', { name: /Edit transaction Rainy day/ })).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: /Select transaction Rainy day/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Trash transaction Rainy day' }).first().click();
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await page.getByRole('link', { name: 'Show trash' }).click();
  await page.getByRole('button', { name: 'Restore transaction Rainy day' }).first().click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(page.getByRole('row', { name: /Wallet.*\$70\.00/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Savings.*\$30\.00/ })).toBeVisible();
});
