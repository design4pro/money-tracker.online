import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi } from './api';
import { addAccount, gotoHydrated, navigateTo, openDialog, rowAction } from './helpers';

/** Signs up, adds the accounts through the API and opens the Accounts page. Returns the account ids by name. */
async function withAccounts(page: Page, accounts: [name: string, balance: string][]) {
  await signUpByApi(page);
  const ids: Record<string, string> = {};
  for (const [name, balance] of accounts) ids[name] = await createAccount(api(page), name, balance);
  await gotoHydrated(page, '/accounts');
  await expect(page.getByRole('heading', { level: 1, name: 'Accounts' })).toBeVisible();
  return ids;
}

test('an account is added through the dialog', async ({ page }) => {
  await withAccounts(page, []);
  await addAccount(page, 'Wallet', '100');
  await expect(page.getByRole('row', { name: /Wallet.*USD\s100\.00/ })).toBeVisible();
});

test("a credit card's limit is set when it is added and changed in the edit dialog", async ({ page }) => {
  await withAccounts(page, []);
  const limits = async () =>
    (await api(page).get<{ name: string; creditLimit: string; refCreditLimit: string }[]>('/api/accounts')).map(
      ({ name, creditLimit, refCreditLimit }) => ({ name, creditLimit, refCreditLimit }),
    );

  const add = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await add.getByLabel('Name', { exact: true }).fill('Visa');
  await expect(add.getByLabel('Credit limit')).toHaveCount(0);
  await add.getByLabel('Account type').selectOption('Credit card');
  await add.getByLabel('Credit limit').fill('2500');
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole('row', { name: /Visa/ })).toBeVisible();
  expect(await limits()).toEqual([{ name: 'Visa', creditLimit: '2500', refCreditLimit: '2500' }]);

  await rowAction(page, 'account Visa', 'Edit');
  const edit = page.getByRole('dialog', { name: 'Edit account Visa' });
  await expect(edit.getByLabel('Credit limit')).toHaveValue('2500.00');
  await edit.getByLabel('Credit limit').fill('3000.5');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  expect(await limits()).toEqual([{ name: 'Visa', creditLimit: '3000.5', refCreditLimit: '3000.5' }]);
});

test('a dialog opened with the keyboard from a row menu gives focus back to that row', async ({ page }) => {
  await withAccounts(page, [['Empty', '0']]);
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
});

test('an account is renamed', async ({ page }) => {
  await withAccounts(page, [['Wallet', '100']]);
  await rowAction(page, 'account Wallet', 'Edit');
  const dialog = page.getByRole('dialog', { name: 'Edit account Wallet' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Name').fill('Cash wallet');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Cash wallet.*USD\s100\.00/ })).toBeVisible();
});

test('adjusting the balance records the difference as a transaction', async ({ page }) => {
  await withAccounts(page, [['Cash wallet', '100']]);
  await rowAction(page, 'account Cash wallet', 'Adjust balance');
  await page.getByRole('dialog').getByLabel('New balance').fill('80.5');
  await page.getByRole('dialog').getByRole('button', { name: 'Adjust balance', exact: true }).click();
  await expect(page.getByRole('row', { name: /Cash wallet.*USD\s80\.50/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Balance adjustment.*−USD\s19\.50/ })).toBeVisible();
});

test('an account is archived and unarchived', async ({ page }) => {
  await withAccounts(page, [['Cash wallet', '100']]);
  await rowAction(page, 'account Cash wallet', 'Archive');
  await expect(page.getByRole('row', { name: /Cash wallet.*Archived/ })).toBeVisible();
  await rowAction(page, 'account Cash wallet', 'Unarchive');
  await expect(page.getByRole('row', { name: /Cash wallet.*Active/ })).toBeVisible();
});

test('an account is deleted only while it has no transactions', async ({ page }) => {
  await signUpByApi(page);
  const accountId = await createAccount(api(page), 'Cash wallet', '100');
  await createTransaction(api(page), { accountId, amount: '19.5' });
  await createAccount(api(page), 'Empty', '0');
  await gotoHydrated(page, '/accounts');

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
  await signUpByApi(page);
  await gotoHydrated(page, '/settings');
  await page.getByRole('checkbox', { name: /^PLN - / }).check();
  await page.getByRole('checkbox', { name: /^EUR - / }).check();
  await page.getByRole('button', { name: 'Save currencies' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Currencies saved.' })).toBeVisible();

  await navigateTo(page, 'Accounts');
  const dialog = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  const options = dialog.getByLabel('Currency').getByRole('option');
  await expect(options).toHaveText([/^EUR - /, /^PLN - /]);
});
