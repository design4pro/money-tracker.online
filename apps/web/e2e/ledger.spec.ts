import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, signUpByApi } from './api';
import {
  addAccount,
  addTransaction,
  gotoHydrated,
  navigateTo,
  openDialog,
  openFilters,
  openNewTransaction,
} from './helpers';

/** Signs up with Wallet (100) and Savings (500), and Coffee beans and Groceries on Wallet, through the API. */
async function seedLedger(page: Page, coffee = '12.5'): Promise<void> {
  await signUpByApi(page);
  const client = api(page);
  const wallet = await createAccount(client, 'Wallet', '100');
  await createAccount(client, 'Savings', '500');
  await createTransaction(client, { accountId: wallet, amount: coffee, note: 'Coffee beans', day: '2026-01-10' });
  await createTransaction(client, { accountId: wallet, amount: '30', note: 'Groceries', day: '2026-01-11' });
  await gotoHydrated(page, '/transactions');
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();
}

test('accounts and transactions are created through the forms', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Savings', '500');
  await gotoHydrated(page, '/accounts');

  const accounts = page.getByRole('region', { name: 'Accounts' });
  await addAccount(page, 'Wallet', '100');
  await expect(accounts.getByRole('row', { name: /Wallet.*USD\s100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  const table = page.getByRole('region', { name: 'Transactions' });
  await addTransaction(page, { account: 'Wallet', amount: '12.5', note: 'Coffee beans', date: '2026-01-10' });
  await expect(table.getByRole('row', { name: /Coffee beans/ })).toBeVisible();
  await addTransaction(page, { account: 'Wallet', amount: '30', note: 'Groceries', date: '2026-01-11' });

  await expect(table.getByRole('row', { name: /Groceries.*−USD\s30\.00/ })).toBeVisible();
  await expect(table.getByRole('row', { name: /Coffee beans.*−USD\s12\.50/ })).toBeVisible();
});

test('an expense with a category and an income are added through the form', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '1000');
  await gotoHydrated(page, '/transactions');

  await addTransaction(page, { amount: '40', category: 'Food & drinks' });
  await expect(page.getByRole('row', { name: /Food & drinks/ })).toBeVisible();
  await addTransaction(page, { type: 'Income', amount: '300' });
  await expect(page.getByRole('row', { name: /\+USD\s300\.00/ })).toBeVisible();
});

test('filtering by account keeps the selection in the URL and shows it as a removable chip', async ({ page }) => {
  await seedLedger(page);
  const table = page.getByRole('region', { name: 'Transactions' });
  await expect(table.getByRole('row', { name: /Coffee beans/ })).toBeVisible();

  const filters = await openFilters(page);
  await filters.getByLabel('Filter by account').selectOption({ label: 'Savings' });
  await filters.getByRole('button', { name: 'Apply filters' }).click();
  await expect(filters).toBeHidden();
  await expect(page).toHaveURL(/accountId=/);
  await expect(page.getByText('No transactions match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove filter: Account: Savings' }).click();
  await expect(table.getByRole('row', { name: /Coffee beans/ })).toBeVisible();
});

test('editing a transaction moves the balance by the difference', async ({ page }) => {
  await seedLedger(page);
  const table = page.getByRole('region', { name: 'Transactions' });

  // The dialog opens with focus on the amount.
  await page.getByRole('button', { name: 'Edit transaction Coffee beans' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await expect(edit.getByLabel('Amount', { exact: true })).toBeFocused();
  await edit.getByLabel('Amount', { exact: true }).fill('20');
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  await expect(table.getByRole('row', { name: /Coffee beans.*−USD\s20\.00/ })).toBeVisible();

  await navigateTo(page, 'Accounts');
  const accounts = page.getByRole('region', { name: 'Accounts' });
  await expect(accounts.getByRole('row', { name: /Wallet.*USD\s50\.00/ })).toBeVisible();
  await expect(accounts.getByRole('row', { name: /Savings.*USD\s500\.00/ })).toBeVisible();
});

test('moving a transaction to another account takes it off one balance and puts it on the other', async ({ page }) => {
  await seedLedger(page, '20');
  const table = page.getByRole('region', { name: 'Transactions' });

  await page.getByRole('button', { name: 'Edit transaction Groceries' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit transaction' });
  await edit.getByLabel('Account', { exact: true }).selectOption({ label: 'Savings' });
  await edit.getByRole('button', { name: 'Save changes' }).click();
  await expect(edit).toBeHidden();
  await expect(table.getByRole('row', { name: /Groceries Savings/ })).toBeVisible();
  await navigateTo(page, 'Accounts');
  const accounts = page.getByRole('region', { name: 'Accounts' });
  await expect(accounts.getByRole('row', { name: /Wallet.*USD\s80\.00/ })).toBeVisible();
  await expect(accounts.getByRole('row', { name: /Savings.*USD\s470\.00/ })).toBeVisible();
});

test('forms announce server-side validation errors and keep the input', async ({ page }) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');
  await gotoHydrated(page, '/accounts');

  const account = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await account.getByRole('button', { name: 'Add account' }).click();
  await expect(account.getByLabel('Name')).toBeFocused(); // native required validation stops the empty submit

  await account.getByLabel('Name').fill('Broken');
  await account.getByLabel('Opening balance').fill('abc');
  await account.getByRole('button', { name: 'Add account' }).click();
  await expect(account.getByRole('alert')).toBeVisible();
  await expect(account.getByLabel('Opening balance')).toHaveValue('abc');
  await page.keyboard.press('Escape');
  await expect(account).toBeHidden();

  await navigateTo(page, 'Transactions');
  const transaction = await openNewTransaction(page);
  await transaction.getByLabel('Amount', { exact: true }).fill('0');
  await transaction.getByRole('button', { name: 'Add transaction' }).click();
  await expect(transaction.getByRole('alert')).toBeVisible();
});

test('a direct visit to the transactions page without accounts explains what to do', async ({ page }) => {
  await signUpByApi(page);
  await gotoHydrated(page, '/transactions');
  await expect(page.getByText('Add an account first to record transactions.')).toBeVisible();
  // One message only: the empty list does not add its own.
  await expect(page.getByText('No transactions yet.')).toHaveCount(0);
});

test('a transaction added while viewing an account starts on that account, and focus comes back after', async ({
  page,
}) => {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', '100');
  await createAccount(api(page), 'Savings', '500');
  await gotoHydrated(page, '/accounts');

  // The sidebar opens the account's transactions.
  await page
    .getByRole('navigation', { name: 'Accounts' })
    .getByRole('link', { name: /Savings/ })
    .click();
  await expect(page).toHaveURL(/accountId=/);

  // The page's own button opens the same dialog, already on the account being viewed.
  const add = page.getByRole('button', { name: 'Add transaction' });
  const dialog = await openDialog(page, add, 'New transaction');
  await expect(dialog.getByLabel('Account', { exact: true }).locator('option:checked')).toHaveText('Savings');
  // Closing it gives focus back to the button that opened it.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();
  await expect(page).toHaveURL(/accountId=/);

  // The header button preselects the viewed account too, and gives focus back to itself.
  const header = await openNewTransaction(page);
  await expect(header.getByLabel('Account', { exact: true }).locator('option:checked')).toHaveText('Savings');
  await page.keyboard.press('Escape');
  await expect(header).toBeHidden();
  await expect(page.getByRole('button', { name: 'New transaction' })).toBeFocused();

  await openNewTransaction(page);
  await expect(header.getByLabel('Account', { exact: true }).locator('option:checked')).toHaveText('Savings');
  await header.getByLabel('Amount', { exact: true }).fill('7');
  await header.getByLabel('Note', { exact: true }).fill('Interest fee');
  await header.getByRole('button', { name: 'Add transaction' }).click();
  await expect(header).toBeHidden();
  await expect(page.getByRole('row', { name: /Interest fee Savings/ })).toBeVisible();
});
