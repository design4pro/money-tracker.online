import { expect, test, type Locator, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, pressUntilFocused } from './helpers';

/** Signs up with the tags Trip, Work and Own, an account and an expense "Dinner" with no category or tags. */
async function seed(page: Page): Promise<{ client: Api; tags: Record<string, string> }> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const wallet = await createAccount(client, 'Wallet', '1000');
  await createTransaction(client, { accountId: wallet, amount: '10', note: 'Dinner', day: '2026-03-01' });
  const tags: Record<string, string> = {};
  for (const name of ['Own', 'Trip', 'Work']) {
    tags[name] = (await client.send('POST', '/api/tags', { name, color: '#3b82f6' })).id;
  }
  return { client, tags };
}

/**
 * Picks an option of a focused select by typing its name. A select keeps what was typed for a second, so a pick right
 * after another one is typed again once that has run out.
 */
async function typeOption(page: Page, select: Locator, text: string, value: string) {
  await expect(select).toBeFocused();
  await expect(async () => {
    await page.keyboard.type(text);
    await expect(select).toHaveValue(value, { timeout: 100 });
  }).toPass({ intervals: [1_100] });
}

const checkbox = (scope: Locator, name: string) => scope.getByRole('checkbox', { name, exact: true });

async function expectTicked(scope: Locator, ticked: string[]) {
  for (const name of ['Own', 'Trip', 'Work']) {
    await expect(checkbox(scope, name)).toBeChecked({ checked: ticked.includes(name) });
  }
}

/** Tabs to a tag's checkbox from wherever focus is, and toggles it. */
async function toggle(page: Page, scope: Locator, name: string) {
  await pressUntilFocused(page, 'Tab', checkbox(scope, name));
  await page.keyboard.press('Space');
}

const defaultTags = async (client: Api, category: string) => {
  const categories = await client.get<{ name: string; defaultTagIds: string[] }[]>('/api/categories');
  return [...categories.find((c) => c.name === category)!.defaultTagIds].sort();
};

test('a category is given default tags when added and edited, by keyboard', async ({ page }) => {
  const { client, tags } = await seed(page);
  await gotoHydrated(page, '/settings/categories');
  const name = page.getByLabel('Name', { exact: true });
  const picker = page.getByRole('group', { name: 'Default tags' });

  await name.focus();
  await page.keyboard.type('Voyage');
  await toggle(page, picker, 'Trip');
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('row', { name: /Voyage/ })).toBeVisible();
  await expectTicked(picker, []);
  expect(await defaultTags(client, 'Voyage')).toEqual([tags.Trip]);

  const edit = page.getByRole('button', { name: 'Edit category Voyage' });
  await edit.focus();
  await page.keyboard.press('Enter');
  await expect(name).toBeFocused();
  await expectTicked(picker, ['Trip']);
  await toggle(page, picker, 'Work');
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(edit).toBeFocused();
  expect(await defaultTags(client, 'Voyage')).toEqual([tags.Trip, tags.Work].sort());

  // They are still there after a reload.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await edit.focus();
  await page.keyboard.press('Enter');
  await expectTicked(picker, ['Trip', 'Work']);
});

/** A category "Voyage" with the default tag Trip and a category "Office" with Work. */
async function seedCategories(client: Api, tags: Record<string, string>) {
  await client.send('POST', '/api/categories', { name: 'Voyage', color: '#3b82f6', tagIds: [tags.Trip] });
  await client.send('POST', '/api/categories', { name: 'Office', color: '#3b82f6', tagIds: [tags.Work] });
  return categoryIds(client);
}

test('picking, switching and clearing a category ticks its tags on a new transaction', async ({ page }) => {
  const { client, tags } = await seed(page);
  const categories = await seedCategories(client, tags);
  await gotoHydrated(page, '/transactions');

  const opener = page.getByRole('button', { name: 'New transaction' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New transaction' });
  await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  await page.keyboard.type('7');
  const category = dialog.getByLabel('Category', { exact: true });

  await category.focus();
  await typeOption(page, category, 'Voyage', categories.Voyage!);
  await expectTicked(dialog, ['Trip']);
  await toggle(page, dialog, 'Own');

  await category.focus();
  await typeOption(page, category, 'Office', categories.Office!);
  await expectTicked(dialog, ['Own', 'Work']);
  await typeOption(page, category, 'No category', '');
  await expectTicked(dialog, ['Own']);
  await typeOption(page, category, 'Voyage', categories.Voyage!);
  await expectTicked(dialog, ['Own', 'Trip']);

  await dialog.getByLabel('Note', { exact: true }).focus();
  await page.keyboard.type('Taxi');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  const { items } = await client.get<{ items: { note: string; tagIds: string[] }[] }>('/api/transactions');
  expect([...items.find((item) => item.note === 'Taxi')!.tagIds].sort()).toEqual([tags.Own, tags.Trip].sort());
});

test('the category ticks its tags on an edited transaction and keeps the ones it already had', async ({ page }) => {
  const { client, tags } = await seed(page);
  const categories = await seedCategories(client, tags);
  await gotoHydrated(page, '/transactions');

  const edit = page.getByRole('button', { name: 'Edit transaction Dinner' });
  const dialog = page.getByRole('dialog', { name: 'Edit transaction' });
  const category = dialog.getByLabel('Category', { exact: true });
  const openEdit = async () => {
    await edit.focus();
    await page.keyboard.press('Enter');
    await expect(dialog.getByLabel('Amount', { exact: true })).toBeFocused();
  };
  const save = async () => {
    await dialog.getByLabel('Note', { exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeFocused();
  };

  await openEdit();
  await category.focus();
  await typeOption(page, category, 'Voyage', categories.Voyage!);
  await expectTicked(dialog, ['Trip']);
  await typeOption(page, category, 'Office', categories.Office!);
  await expectTicked(dialog, ['Work']);
  await typeOption(page, category, 'No category', '');
  await expectTicked(dialog, []);
  await typeOption(page, category, 'Voyage', categories.Voyage!);
  await save();

  // The saved tags belong to the transaction now, so another category adds to them.
  await openEdit();
  await expectTicked(dialog, ['Trip']);
  await category.focus();
  await typeOption(page, category, 'Office', categories.Office!);
  await expectTicked(dialog, ['Trip', 'Work']);
  await typeOption(page, category, 'No category', '');
  await expectTicked(dialog, ['Trip']);
});
