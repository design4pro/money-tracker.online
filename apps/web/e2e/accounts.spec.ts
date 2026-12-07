import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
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
  await expect(add.getByLabel(/Credit limit/)).toHaveCount(0);
  // The dialog hangs from the top, so the field coming in moves nothing above it.
  await add.evaluate((dialog) => Promise.all(dialog.getAnimations().map((animation) => animation.finished)));
  const typeBefore = await add.getByLabel('Account type').boundingBox();
  await add.getByLabel('Account type').selectOption('Credit card');
  expect(await add.getByLabel('Account type').boundingBox()).toEqual(typeBefore);
  await add.getByLabel('Credit limit (USD)').fill('2500');
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole('row', { name: /Visa/ })).toBeVisible();
  expect(await limits()).toEqual([{ name: 'Visa', creditLimit: '2500', refCreditLimit: '2500' }]);

  await rowAction(page, 'account Visa', 'Edit');
  const edit = page.getByRole('dialog', { name: 'Edit account Visa' });
  await expect(edit.getByLabel('Credit limit (USD)')).toHaveValue('2500.00');
  await edit.getByLabel('Credit limit (USD)').fill('3000.5');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  expect(await limits()).toEqual([{ name: 'Visa', creditLimit: '3000.5', refCreditLimit: '3000.5' }]);
});

test('a limit the type does not use reads as an amount, and a missing exchange rate reads in plain words', async ({
  page,
}) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  await client.send('PUT', '/api/settings/currencies', { codes: ['USD', 'CHF'] });
  await client.send('POST', '/api/accounts', {
    name: 'Store card',
    category: 'general',
    currencyCode: 'USD',
    initialBalance: '0',
    creditLimit: '5000',
  });
  // The sample rates, which other specs store in local D1, cover EUR and PLN only: CHF has no rate, so the card is
  // created with its base-currency values.
  await client.send('POST', '/api/accounts', {
    name: 'Visa CHF',
    category: 'credit-card',
    currencyCode: 'CHF',
    initialBalance: '0',
    refInitialBalance: '0',
    creditLimit: '2000',
    refCreditLimit: '2200',
  });
  await gotoHydrated(page, '/accounts');

  await rowAction(page, 'account Store card', 'Edit');
  const store = page.getByRole('dialog', { name: 'Edit account Store card' });
  const limit = store.getByRole('group', { name: 'Credit limit (USD)' });
  await expect(limit).toHaveAccessibleDescription('Change it on a Credit card or Overdraft.');
  await expect(limit.getByText('USD 5,000.00')).toBeVisible();
  await expect(limit.getByRole('textbox')).toHaveCount(0);
  await store.getByRole('button', { name: 'Cancel' }).click();
  await expect(store).toBeHidden();

  await rowAction(page, 'account Visa CHF', 'Edit');
  const visa = page.getByRole('dialog', { name: 'Edit account Visa CHF' });
  await visa.getByLabel('Credit limit (CHF)').fill('2500');
  await visa.getByRole('button', { name: 'Save changes' }).click();
  await expect(visa.getByRole('alert')).toHaveText(
    /^There is no CHF to USD exchange rate yet, so the credit limit cannot be saved\. Try again tomorrow\.$/,
  );
  await visa.getByRole('button', { name: 'Cancel' }).click();
  await expect(visa).toBeHidden();

  const add = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await add.getByLabel('Name', { exact: true }).fill('Franc card');
  await add.getByLabel('Account type').selectOption('Credit card');
  await add.getByLabel('Currency').selectOption('CHF');
  await add.getByLabel('Credit limit (CHF)').fill('1000');
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(add.getByRole('alert')).toHaveText(
    /^There is no CHF to USD exchange rate yet, so the credit limit cannot be saved\. Try again tomorrow\.$/,
  );
  await add.getByLabel('Opening balance').fill('-120');
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(add.getByRole('alert')).toHaveText(
    /^There is no CHF to USD exchange rate yet, so the opening balance cannot be saved\. Try again tomorrow\.$/,
  );
  // An empty balance and no limit are 0 in any currency, so the card is added without a rate.
  await add.getByLabel('Opening balance').fill('');
  await add.getByLabel('Credit limit (CHF)').fill('');
  await add.getByRole('button', { name: 'Add account' }).click();
  await expect(add).toBeHidden();
  await expect(page.getByRole('row', { name: /Franc card/ })).toBeVisible();
});

test('on a phone, the Account type field stays put when the type brings in the credit limit', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await withAccounts(page, []);
  const add = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await expect(add.getByLabel(/Credit limit/)).toHaveCount(0);
  await add.evaluate((dialog) => Promise.all(dialog.getAnimations().map((animation) => animation.finished)));
  const type = add.getByLabel('Account type');
  const before = await type.boundingBox();
  const dialogBefore = await add.boundingBox();
  await type.selectOption('Credit card');
  await expect(add.getByLabel('Credit limit (USD)')).toBeVisible();
  expect(await type.boundingBox()).toEqual(before);
  // The hidden reserve holds the field's room, so the dialog keeps its size too.
  expect(await add.boundingBox()).toEqual(dialogBefore);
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
  const form = page.getByRole('form', { name: 'My currencies' });
  await form.getByRole('checkbox', { name: /^PLN - / }).check();
  await form.getByRole('checkbox', { name: /^EUR - / }).check();
  await form.getByRole('button', { name: 'Save currencies' }).click();
  await expect(form.getByRole('status')).toHaveText('Currencies saved.');

  await navigateTo(page, 'Accounts');
  const dialog = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  const options = dialog.getByLabel('Currency').getByRole('option');
  await expect(options).toHaveText([/^EUR - /, /^PLN - /]);
});
