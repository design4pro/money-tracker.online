import { expect, test, type Page } from '@playwright/test';

import { gotoHydrated, navigateTo, signUp } from './helpers';

async function addAccount(page: Page, name: string, openingBalance: string) {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Opening balance').fill(openingBalance);
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
}

async function addTransaction(
  page: Page,
  tx: { account: string; amount: string; note: string; date: string; type?: 'Expense' | 'Income' },
) {
  const form = page.getByRole('heading', { name: 'Add transaction' }).locator('xpath=ancestor::div[2]');
  await form.getByLabel('Account').selectOption({ label: tx.account });
  await form.getByLabel('Type').selectOption({ label: tx.type ?? 'Expense' });
  await form.getByLabel('Amount').fill(tx.amount);
  await form.getByLabel('Date').fill(tx.date);
  await form.getByLabel('Note', { exact: true }).fill(tx.note);
  await form.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.getByRole('row', { name: new RegExp(tx.note) })).toBeVisible();
}

test('accounts and transactions are created and edited through the forms, and balances follow', async ({ page }) => {
  await signUp(page);

  const accounts = page.getByRole('region', { name: 'Accounts' });
  await addAccount(page, 'Wallet', '100');
  await addAccount(page, 'Savings', '500');
  await expect(accounts.getByRole('row', { name: /Wallet.*\$100\.00/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('heading', { name: 'Add transaction' })).toBeVisible();
  await addTransaction(page, { account: 'Wallet', amount: '12.5', note: 'Coffee beans', date: '2026-01-10' });
  await addTransaction(page, { account: 'Wallet', amount: '30', note: 'Groceries', date: '2026-01-11' });

  const table = page.getByRole('region', { name: 'Transactions' });
  await expect(table.getByRole('row', { name: /Groceries.*-\$30\.00/ })).toBeVisible();
  await expect(table.getByRole('row', { name: /Coffee beans.*-\$12\.50/ })).toBeVisible();

  // Filtering by account keeps the selection in the URL.
  await page.getByLabel('Filter by account').selectOption({ label: 'Savings' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL(/accountId=/);
  await expect(page.getByText('No transactions yet.')).toBeVisible();
  await page.getByLabel('Filter by account').selectOption({ label: 'All accounts' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(table.getByRole('row', { name: /Coffee beans/ })).toBeVisible();

  // Editing moves the balance by the difference and moves focus into the form.
  await page.getByRole('button', { name: 'Edit transaction Coffee beans' }).click();
  await expect(page.getByRole('heading', { name: 'Edit transaction' })).toBeVisible();
  await expect(page.getByLabel('Amount', { exact: true })).toBeFocused();
  await page.getByLabel('Amount', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Add transaction' })).toBeVisible();
  await expect(table.getByRole('row', { name: /Coffee beans.*-\$20\.00/ })).toBeVisible();

  await navigateTo(page, 'Accounts');
  await expect(accounts.getByRole('row', { name: /Wallet.*\$50\.00/ })).toBeVisible();
  await expect(accounts.getByRole('row', { name: /Savings.*\$500\.00/ })).toBeVisible();

  // Moving a transaction to another account takes it off one balance and puts it on the other.
  await navigateTo(page, 'Transactions');
  await page.getByRole('button', { name: 'Edit transaction Groceries' }).click();
  await page.getByLabel('Account', { exact: true }).selectOption({ label: 'Savings' });
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Add transaction' })).toBeVisible();
  await expect(table.getByRole('row', { name: /Savings.*Groceries/ })).toBeVisible();
  await navigateTo(page, 'Accounts');
  await expect(accounts.getByRole('row', { name: /Wallet.*\$80\.00/ })).toBeVisible();
  await expect(accounts.getByRole('row', { name: /Savings.*\$470\.00/ })).toBeVisible();
});

test('forms announce server-side validation errors and keep the input', async ({ page }) => {
  await signUp(page);
  await addAccount(page, 'Wallet', '100');

  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByLabel('Name')).toBeFocused(); // native required validation stops the empty submit

  await page.getByLabel('Name').fill('Broken');
  await page.getByLabel('Opening balance').fill('abc');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Opening balance')).toHaveValue('abc');

  await navigateTo(page, 'Transactions');
  await page.getByLabel('Amount').fill('0');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});

test('a direct visit to the transactions page without accounts explains what to do', async ({ page }) => {
  await signUp(page);
  await gotoHydrated(page, '/transactions');
  await expect(page.getByText('Add an account first to record transactions.')).toBeVisible();
});
