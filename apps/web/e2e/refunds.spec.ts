import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, openNewTransaction, pressUntilFocused, rowAction } from './helpers';

/**
 * Signs up in USD with an expense "Shoes" of 100 on Wallet and two incomes on Savings that could refund it
 * ("Returned" of 60, "Voucher" of 55), then opens Transactions.
 */
async function seed(page: Page): Promise<Api> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '1000');
  const savings = await createAccount(client, 'Savings', '0');
  await createTransaction(client, { accountId: wallet, amount: '100', note: 'Shoes' });
  await createTransaction(client, { accountId: savings, amount: '55', type: 'income', note: 'Voucher' });
  await createTransaction(client, { accountId: savings, amount: '60', type: 'income', note: 'Returned' });
  await gotoHydrated(page, '/transactions');
  return client;
}

const editDialog = (page: Page) => page.getByRole('dialog', { name: 'Edit transaction' });

test('a refund is linked, a second one refused then linked in part, and one removed, by keyboard', async ({ page }) => {
  await seed(page);

  await page.getByRole('button', { name: 'More actions for transaction Shoes' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await pressUntilFocused(page, 'ArrowDown', page.getByRole('menuitem', { name: 'Edit', exact: true }));
  await page.keyboard.press('Enter');

  const dialog = editDialog(page);
  const refunds = dialog.getByRole('region', { name: 'Refunds' });
  await expect(refunds.getByText('No refunds linked.')).toBeVisible();
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  // Backwards from the form's first fields, focus wraps to the end of the dialog, where the section is.
  const add = refunds.getByRole('button', { name: 'Add a refund…' });
  await pressUntilFocused(page, 'Shift+Tab', add);
  await page.keyboard.press('Enter');

  const picker = page.getByRole('dialog', { name: 'Add a refund' });
  const search = picker.getByRole('combobox', { name: 'Search notes' });
  await expect(search).toBeFocused();
  // The closest amount comes first, as the API orders them.
  await expect(picker.getByRole('option')).toHaveText([/Returned.*Savings.*\+USD\s60\.00/, /Voucher.*\+USD\s55\.00/]);
  await page.keyboard.press('Enter');
  await expect(picker).toBeHidden();
  const links = refunds.getByRole('list', { name: 'Linked refunds' }).getByRole('listitem');
  await expect(links).toHaveText([/Returned.*Savings.*\+USD\s60\.00.*Refunds USD\s60\.00 of this/]);
  await expect(add).toBeFocused();

  // The whole voucher would give back more than the shoes cost.
  await page.keyboard.press('Enter');
  await page.keyboard.type('Vouch');
  await expect(picker.getByRole('option')).toHaveText([/Voucher/]);
  await page.keyboard.press('Enter');
  await expect(picker.getByRole('alert')).toHaveText("the shares would add up to more than the original's amount");

  const partial = picker.getByRole('textbox', { name: 'Partial amount (optional)' });
  await pressUntilFocused(page, 'Shift+Tab', partial);
  await page.keyboard.type('40');
  await pressUntilFocused(page, 'Tab', search);
  await page.keyboard.press('Enter');
  await expect(picker).toBeHidden();
  await expect(links).toHaveCount(2);
  await expect(links.filter({ hasText: 'Voucher' })).toContainText(/Refunds USD\s40\.00 of this/);
  await expect(add).toBeFocused();

  await pressUntilFocused(page, 'Shift+Tab', refunds.getByRole('button', { name: /^Remove refund link: Returned/ }));
  await page.keyboard.press('Enter');
  await expect(links).toHaveText([/Voucher/]);
  await expect(add).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('an income is linked to the purchase it refunds, and Escape closes only the picker', async ({ page }) => {
  const client = await seed(page);

  await rowAction(page, 'transaction Returned', 'Edit');
  const refunds = editDialog(page).getByRole('region', { name: 'Refunds' });
  const open = refunds.getByRole('button', { name: 'This refunds…' });
  await open.click();
  const picker = page.getByRole('dialog', { name: 'This refunds' });
  await expect(picker.getByRole('combobox', { name: 'Search notes' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(open).toBeFocused();

  await open.click();
  await picker.getByRole('option', { name: /Shoes.*Wallet.*−USD\s100\.00/ }).click();
  await expect(picker).toBeHidden();
  await expect(refunds.getByRole('listitem')).toHaveText([/Shoes.*Wallet.*USD\s60\.00 of this refunds it/]);
  const { items } = await client.get<{ items: { note: string; refund: { role: string } | null }[] }>(
    '/api/transactions',
  );
  expect(items.find((item) => item.note === 'Returned')?.refund?.role).toBe('refund');
});

test('the New transaction dialog has no Refunds section', async ({ page }) => {
  await seed(page);
  const dialog = await openNewTransaction(page);
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Refunds' })).toHaveCount(0);
});
