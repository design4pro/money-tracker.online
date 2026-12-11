import { expect, test, type Page } from '@playwright/test';

import { api, signUpByApi, type Api } from './api';
import { gotoHydrated, pressUntilFocused } from './helpers';

/** Signs up with the payees Corner Shop (two aliases) and Bakery, then opens the Payees page. */
async function seed(page: Page): Promise<Api> {
  await signUpByApi(page);
  const client = api(page);
  await client.send('POST', '/api/payees', { name: 'Corner Shop', aliases: ['SHOP 123', 'CORNER SHP'] });
  await client.send('POST', '/api/payees', { name: 'Bakery' });
  await gotoHydrated(page, '/settings/payees');
  return client;
}

const ignoredOnServer = async (client: Api) =>
  (await client.get<{ name: string }[]>('/api/payees/ignored-names')).map((entry) => entry.name);

const field = (page: Page) => page.getByLabel('Name to ignore');
const ignoredList = (page: Page) => page.getByRole('list', { name: 'Ignored names' }).getByRole('listitem');
const payeeRow = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(name) });
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

async function typeName(page: Page, name: string): Promise<void> {
  await field(page).focus();
  await page.keyboard.type(name);
}

/** Opens a payee's "…" menu and picks an item, from the keyboard. */
async function pickByKeyboard(page: Page, payee: string, item: string): Promise<void> {
  await page.getByRole('button', { name: `More actions for payee ${payee}` }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await pressUntilFocused(page, 'ArrowDown', page.getByRole('menuitem', { name: item, exact: true }));
  await page.keyboard.press('Enter');
}

test('names are added to the ignored list and removed from it, by keyboard', async ({ page }) => {
  const client = await seed(page);
  await expect(page.getByText('No ignored names.')).toBeVisible();

  await typeName(page, 'CARD PAYMENT');
  await page.keyboard.press('Enter');
  await expect(ignoredList(page)).toHaveText([/CARD PAYMENT/]);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();

  await page.keyboard.type('TRANSFER');
  await pressUntilFocused(page, 'Tab', page.getByRole('button', { name: 'Add name' }));
  await page.keyboard.press('Enter');
  await expect(ignoredList(page)).toHaveText([/TRANSFER/, /CARD PAYMENT/]);
  await expect(field(page)).toBeFocused();

  await page.keyboard.type('transfer');
  await page.keyboard.press('Enter');
  await expect(status(page, 'TRANSFER is already ignored.')).toBeVisible();
  await expect(ignoredList(page)).toHaveCount(2);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await expect(ignoredList(page)).toHaveText([/TRANSFER/, /CARD PAYMENT/]);

  await page.getByRole('button', { name: 'Remove ignored name TRANSFER' }).focus();
  await page.keyboard.press('Enter');
  await expect(ignoredList(page)).toHaveText([/CARD PAYMENT/]);
  await expect(status(page, 'Removed TRANSFER.')).toBeFocused();

  await page.getByRole('button', { name: 'Remove ignored name CARD PAYMENT' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No ignored names.')).toBeVisible();
  await expect(status(page, 'Removed CARD PAYMENT.')).toBeFocused();
  expect(await ignoredOnServer(client)).toEqual([]);
});

test('ignoring a name that stands for a payee asks before deleting that payee, by keyboard', async ({ page }) => {
  const client = await seed(page);
  const dialog = page.getByRole('dialog', { name: 'Delete payee Corner Shop?' });

  await typeName(page, 'shop 123');
  await page.keyboard.press('Enter');
  await expect(dialog).toContainText('shop 123');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('shop 123');
  await expect(payeeRow(page, 'Corner Shop')).toBeVisible();
  expect(await ignoredOnServer(client)).toEqual([]);

  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await pressUntilFocused(page, 'Tab', dialog.getByRole('button', { name: 'Delete payee' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(payeeRow(page, 'Corner Shop')).toHaveCount(0);
  await expect(ignoredList(page)).toHaveText([/shop 123/]);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
});

test('"Delete and ignore" lists the names, then deletes the payee and ignores them, by keyboard', async ({ page }) => {
  const client = await seed(page);
  const dialog = page.getByRole('dialog', { name: 'Delete and ignore Corner Shop?' });

  await pickByKeyboard(page, 'Corner Shop', 'Delete and ignore');
  await expect(dialog.getByRole('list', { name: 'Names to ignore' }).getByRole('listitem')).toHaveText([
    'Corner Shop',
    'CORNER SHP',
    'SHOP 123',
  ]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'More actions for payee Corner Shop' })).toBeFocused();
  expect(await ignoredOnServer(client)).toEqual([]);

  await pickByKeyboard(page, 'Corner Shop', 'Delete and ignore');
  await pressUntilFocused(page, 'Tab', dialog.getByRole('button', { name: 'Delete and ignore' }));
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(payeeRow(page, 'Corner Shop')).toHaveCount(0);
  await expect(status(page, 'Deleted Corner Shop.')).toBeFocused();
  await expect(ignoredList(page)).toHaveCount(3);
  expect((await ignoredOnServer(client)).sort()).toEqual(['CORNER SHP', 'Corner Shop', 'SHOP 123']);

  // A plain delete keeps focus on the page too, with the last payee gone.
  await pickByKeyboard(page, 'Bakery', 'Delete');
  const plain = page.getByRole('dialog', { name: 'Delete payee Bakery?' });
  await pressUntilFocused(page, 'Tab', plain.getByRole('button', { name: 'Delete payee' }));
  await page.keyboard.press('Enter');
  await expect(page.getByText('No payees yet.')).toBeVisible();
  await expect(status(page, 'Deleted Bakery.')).toBeFocused();
});

test('a failed "Delete and ignore" says so in the dialog, which keeps focus on its button', async ({ page }) => {
  await seed(page);
  await page.route('**/delete-and-ignore', (route) => route.abort());
  const dialog = page.getByRole('dialog', { name: 'Delete and ignore Corner Shop?' });

  await pickByKeyboard(page, 'Corner Shop', 'Delete and ignore');
  const confirm = dialog.getByRole('button', { name: 'Delete and ignore' });
  await pressUntilFocused(page, 'Tab', confirm);
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(confirm).toBeFocused();
});

test('a payee being edited leaves the form when ignoring its name deletes it', async ({ page }) => {
  await seed(page);
  await page.getByRole('button', { name: 'Edit payee Corner Shop' }).click();
  await expect(page.getByRole('heading', { name: 'Edit payee Corner Shop' })).toBeVisible();

  await typeName(page, 'Corner Shop');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete payee Corner Shop?' });
  await dialog.getByRole('button', { name: 'Delete payee' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Add payee' })).toBeVisible();
  await expect(field(page)).toBeFocused();
});
