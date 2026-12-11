import { expect, test, type Locator, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, pressUntilFocused } from './helpers';

/** Signs up in USD with an expense "Dinner" of 10 on Wallet, then opens Transactions. */
async function seed(page: Page): Promise<Api> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '1000');
  await createTransaction(client, { accountId: wallet, amount: '10', note: 'Dinner', day: '2026-03-01' });
  await gotoHydrated(page, '/transactions');
  return client;
}

const dinner = async (client: Api) => {
  const { items } = await client.get<{
    items: { note: string; originalAmount: string | null; originalCurrencyCode: string | null }[];
  }>('/api/transactions');
  const { originalAmount, originalCurrencyCode } = items.find((item) => item.note === 'Dinner')!;
  return { originalAmount, originalCurrencyCode };
};

const editButton = (page: Page) => page.getByRole('button', { name: 'Edit transaction Dinner' });

/** Opens "Edit transaction" for Dinner by keyboard. */
async function openEdit(page: Page) {
  await editButton(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit transaction' });
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  return dialog;
}

const fields = (dialog: Locator) => ({
  currency: dialog.getByLabel('Original currency'),
  amount: dialog.getByLabel('Original amount'),
  fill: dialog.getByRole('button', { name: 'Fill from rate' }),
});

/** Tabs from the note to the original currency and picks `code` by typing it, as a keyboard user does. */
async function pickCurrency(page: Page, dialog: Locator, code: string) {
  await dialog.getByLabel('Note', { exact: true }).focus();
  await pressUntilFocused(page, 'Tab', fields(dialog).currency);
  await page.keyboard.type(code);
  await expect(fields(dialog).currency).toHaveValue(code);
}

test('an original amount is entered, shown in the list, edited and cleared, by keyboard', async ({ page }) => {
  const client = await seed(page);

  let dialog = await openEdit(page);
  await pickCurrency(page, dialog, 'EUR');
  await pressUntilFocused(page, 'Tab', fields(dialog).amount);
  await page.keyboard.type('8.4');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  const row = page.getByRole('row', { name: /Dinner/ });
  await expect(row).toContainText(/−USD\s10\.00.*EUR\s8\.40/);
  await expect(row.getByText(/EUR\s8\.40/)).toBeVisible();
  // The row was reloaded, so focus goes to the page's heading rather than nowhere.
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeFocused();
  expect(await dinner(client)).toEqual({ originalAmount: '8.4', originalCurrencyCode: 'EUR' });

  dialog = await openEdit(page);
  await expect(fields(dialog).currency).toHaveValue('EUR');
  await expect(fields(dialog).amount).toHaveValue('8.40');
  await fields(dialog).amount.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(row).toContainText(/EUR\s9\.00/);

  // One without the other is not saved.
  dialog = await openEdit(page);
  await fields(dialog).amount.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Enter the original amount, or set the currency to None.');
  await expect(fields(dialog).amount).toBeFocused();
  await expect(fields(dialog).amount).toHaveAttribute('aria-invalid', 'true');

  await pressUntilFocused(page, 'Shift+Tab', fields(dialog).currency);
  await page.keyboard.type('None');
  await expect(fields(dialog).currency).toHaveValue('');
  await pressUntilFocused(page, 'Tab', fields(dialog).amount);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(row).not.toContainText('EUR');
  expect(await dinner(client)).toEqual({ originalAmount: null, originalCurrencyCode: null });
});

test('a new transaction is added with an original amount, by keyboard', async ({ page }) => {
  const client = await seed(page);

  await page.getByRole('button', { name: 'New transaction' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New transaction' });
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  await page.keyboard.type('12');
  await dialog.getByLabel('Note', { exact: true }).focus();
  await page.keyboard.type('Taxi');
  await pickCurrency(page, dialog, 'EUR');
  await pressUntilFocused(page, 'Tab', fields(dialog).amount);
  await page.keyboard.type('11.20');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('row', { name: /Taxi/ })).toContainText(/−USD\s12\.00.*EUR\s11\.20/);
  await expect(page.getByRole('button', { name: 'New transaction' })).toBeFocused();
  const { items } = await client.get<{ items: { note: string; originalAmount: string | null }[] }>('/api/transactions');
  expect(items.find((item) => item.note === 'Taxi')?.originalAmount).toBe('11.2');
});

test('the currency list holds every currency except the account’s', async ({ page }) => {
  const client = await seed(page);
  await createAccount(client, 'Zloty', '0', { currencyCode: 'PLN' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  const codes = (await client.get<{ code: string }[]>('/api/currencies')).map((c) => c.code).sort();

  const dialog = await openEdit(page);
  const offered = () =>
    fields(dialog)
      .currency.locator('option')
      .evaluateAll((options) => (options as HTMLOptionElement[]).map((o) => o.value));
  expect(await offered()).toEqual(['', ...codes.filter((code) => code !== 'USD')]);
  await dialog.getByLabel('Account', { exact: true }).selectOption({ label: 'Zloty' });
  expect(await offered()).toEqual(['', ...codes.filter((code) => code !== 'PLN')]);
});

test('Fill from rate fills the amount from the day’s rate, by keyboard', async ({ page }) => {
  const client = await seed(page);
  const asked: Record<string, string>[] = [];
  // A fixed quote, so the rounding does not depend on the rates local D1 holds: 10 × 0.2345 = 2.345.
  await page.route('**/api/rates?*', (route) => {
    asked.push(Object.fromEntries(new URL(route.request().url()).searchParams));
    return route.fulfill({ json: { baseCode: 'USD', quoteCode: 'EUR', date: '2026-03-01', rate: '0.2345' } });
  });

  const dialog = await openEdit(page);
  await pickCurrency(page, dialog, 'EUR');
  await pressUntilFocused(page, 'Tab', fields(dialog).fill);
  await page.keyboard.press('Enter');
  await expect(fields(dialog).amount).toHaveValue('2.35');
  await expect(fields(dialog).fill).toBeFocused();
  expect(asked).toEqual([{ base: 'USD', quote: 'EUR', date: '2026-03-01' }]);

  await fields(dialog).amount.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(await dinner(client)).toEqual({ originalAmount: '2.35', originalCurrencyCode: 'EUR' });
});

test('with no rate for the day the form says so and leaves the amount empty', async ({ page }) => {
  await seed(page);

  const dialog = await openEdit(page);
  // No quote is stored for a day this early, so the API answers 404.
  await dialog.getByLabel('Date', { exact: true }).fill('1990-01-01');
  await pickCurrency(page, dialog, 'EUR');
  await pressUntilFocused(page, 'Tab', fields(dialog).amount);
  await page.keyboard.type('5');
  await pressUntilFocused(page, 'Tab', fields(dialog).fill);
  await page.keyboard.press('Enter');

  await expect(dialog.getByRole('status').filter({ hasText: 'No rate for that day' })).toBeVisible();
  await expect(fields(dialog).amount).toHaveValue('');
  await expect(fields(dialog).fill).toBeFocused();
});

test('a failed rate request shows a message', async ({ page }) => {
  await seed(page);
  await page.route('**/api/rates?*', (route) => route.abort());

  const dialog = await openEdit(page);
  await pickCurrency(page, dialog, 'EUR');
  await pressUntilFocused(page, 'Tab', fields(dialog).fill);
  await page.keyboard.press('Enter');

  await expect(
    dialog.getByRole('status').filter({ hasText: 'Could not get the rate. Try again or type the amount.' }),
  ).toBeVisible();
  await expect(fields(dialog).amount).toHaveValue('');
  await expect(fields(dialog).fill).toBeFocused();
});
