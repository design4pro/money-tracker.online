import { expect, test, type Locator, type Page } from '@playwright/test';

import { api, at, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, rowAction } from './helpers';

/** Signs up in USD with a transfer of 30 from Wallet to Savings noted "Rainy day", and two expenses. */
async function seed(page: Page): Promise<{ client: Api; expenses: string[] }> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const fromAccountId = await createAccount(client, 'Wallet', '1000');
  const toAccountId = await createAccount(client, 'Savings', '0');
  await client.send('POST', '/api/transfers', {
    fromAccountId,
    toAccountId,
    fromAmount: '30',
    toAmount: '30',
    time: at(),
    note: 'Rainy day',
  });
  const expenses = [
    await createTransaction(client, { accountId: fromAccountId, amount: '10', note: 'Alpha' }),
    await createTransaction(client, { accountId: fromAccountId, amount: '20', note: 'Beta' }),
  ];
  return { client, expenses };
}

async function openTransactions(page: Page, query = ''): Promise<void> {
  await gotoHydrated(page, `/transactions${query}`);
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
}

const groupsOf = (client: Api) =>
  client.get<{ id: string; name: string; summary: { count: number } }[]>('/api/transaction-groups');

const membersOf = async (client: Api, groupId: string) =>
  (await client.get<{ items: { note: string | null }[] }>(`/api/transactions?groupId=${groupId}`)).items;

/** The ids of the transfer's two legs. */
const transferIds = async (client: Api) =>
  (await client.get<{ items: { id: string; transferId: string | null }[] }>('/api/transactions')).items
    .filter((t) => t.transferId)
    .map((t) => t.id);

const transferRows = (page: Page) => page.getByRole('row', { name: /Transfer Rainy day/ });

/** Opens the first transfer row's menu and picks an item, with the keyboard only. */
async function pickByKeyboard(page: Page, item: string): Promise<void> {
  const trigger = page.getByRole('button', { name: 'More actions for transfer Rainy day' }).first();
  await trigger.focus();
  await page.keyboard.press('Enter');
  // Opening by keyboard puts focus on the first item.
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await pressUntilFocused(page, 'ArrowDown', page.getByRole('menuitem', { name: item, exact: true }));
  await page.keyboard.press('Enter');
}

/**
 * Presses `key` until `target` has focus, and fails if it never gets there. After each press it waits for focus to
 * leave the element that had it, because a Radix menu moves focus in a timer after the keydown, so focus read right
 * after `keyboard.press` can still be on the previous item.
 */
async function pressUntilFocused(page: Page, key: string, target: Locator): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    const before = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press(key);
    await page.waitForFunction((el) => document.activeElement !== el, before);
    await before.dispose();
  }
  await expect(target).toBeFocused();
}

test('a transfer row joins an existing group with both legs, by keyboard', async ({ page }) => {
  const { client, expenses } = await seed(page);
  await client.send('POST', '/api/transaction-groups', { name: 'Trip', transactionIds: expenses });
  await openTransactions(page);

  // Transfer rows stay out of the bulk bar.
  await expect(transferRows(page)).toHaveCount(2);
  await expect(page.getByRole('checkbox', { name: /Select transaction Rainy day/ })).toHaveCount(0);

  await pickByKeyboard(page, 'Add to group…');
  const dialog = page.getByRole('dialog', { name: 'Add to group' });
  const group = dialog.getByLabel('Group', { exact: true });
  await expect(group).toBeFocused();
  await group.selectOption({ label: 'Trip' });
  const submit = dialog.getByRole('button', { name: 'Add to group' });
  await pressUntilFocused(page, 'Tab', submit);
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('status').filter({ hasText: 'Added to the group "Trip".' })).toBeVisible();
  // Both legs move into the group row.
  await expect(transferRows(page)).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Group: Trip/ })).toContainText('3 transactions');
  // Both legs are members next to the two expenses; the group's count takes a transfer once, as every list summary does.
  const [trip] = await groupsOf(client);
  expect(await membersOf(client, trip!.id)).toHaveLength(4);
  expect(trip?.summary.count).toBe(3);
});

test('a transfer row starts a new group that holds both legs', async ({ page }) => {
  const { client } = await seed(page);
  await openTransactions(page);

  await rowAction(page, 'transfer Rainy day', 'Add to group…');
  const dialog = page.getByRole('dialog', { name: 'Add to group' });
  await dialog.getByLabel('Name', { exact: true }).fill('Savings moves');
  await dialog.getByRole('button', { name: 'Add to group' }).click();
  await expect(dialog).toBeHidden();

  await expect(transferRows(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Group: Savings moves' })).toBeVisible();
  const [group] = await groupsOf(client);
  expect(await membersOf(client, group!.id)).toHaveLength(2);
});

test('a grouped transfer leaves its group with both legs, by keyboard', async ({ page }) => {
  const { client, expenses } = await seed(page);
  const { id } = await client.send('POST', '/api/transaction-groups', {
    name: 'Trip',
    transactionIds: [...expenses, ...(await transferIds(client))],
  });
  await openTransactions(page, `?groupId=${id}`);
  await expect(transferRows(page)).toHaveCount(2);

  await pickByKeyboard(page, 'Remove from group');
  await expect(page.getByRole('status').filter({ hasText: 'Removed from the group.' })).toBeVisible();
  await expect(transferRows(page)).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  expect((await membersOf(client, id)).map((t) => t.note).sort()).toEqual(['Alpha', 'Beta']);
});

test('removing the transfer that is the whole group asks first, then deletes the group', async ({ page }) => {
  const { client } = await seed(page);
  const { id } = await client.send('POST', '/api/transaction-groups', {
    name: 'Savings moves',
    transactionIds: await transferIds(client),
  });
  await openTransactions(page, `?groupId=${id}`);

  await rowAction(page, 'transfer Rainy day', 'Remove from group');
  const confirm = page.getByRole('dialog', { name: 'Delete group "Savings moves"?' });
  await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Delete group' }).click();
  await expect(confirm).toBeHidden();

  // The list leaves the deleted group's filter; the transfer stays, out of any group.
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('status').filter({ hasText: 'Group deleted. Its transactions stay.' })).toBeVisible();
  await expect(transferRows(page)).toHaveCount(2);
  expect(await groupsOf(client)).toEqual([]);
});

test('a transfer row outside a group offers no removal', async ({ page }) => {
  await seed(page);
  await openTransactions(page);
  await page.getByRole('button', { name: 'More actions for transfer Rainy day' }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Add to group…' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Remove from group' })).toHaveCount(0);
});
