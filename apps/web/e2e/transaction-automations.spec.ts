import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, signUpByApi, type Api } from './api';
import { gotoHydrated, navigateTo, rowAction } from './helpers';

const HEADER = 'date,account,type,amount,note';

/** Signs up with the account Wallet and a second category Fuel costs; returns the API client and both category ids. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  await createAccount(client, 'Wallet', '100');
  const { id: fuelCosts } = await client.send('POST', '/api/categories', { name: 'Fuel costs', color: '#336699' });
  return { client, food: (await categoryIds(client))['Food & drinks']!, fuelCosts };
}

const fuelBody = (name: string, categoryId: string) => ({
  name,
  conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['fuel'] }] },
  actions: [{ type: 'set_category', categoryId }],
});

const importFuel = (client: Api) =>
  client.send('POST', '/api/import/transactions', {
    csv: [HEADER, `${new Date().toISOString().slice(0, 10)},Wallet,expense,12.50,Fuel stop`, ''].join('\n'),
  });

async function expectNoViolations(page: Page, label: string) {
  // A dialog fades in; axe would measure contrast against the half-transparent frame. An animation that is
  // cancelled instead of finishing rejects `finished`, which is no reason to stop waiting for the others.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)), // a cancelled animation rejects
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    label,
  ).toEqual([]);
}

test('an automation is created in the editor and a CSV import then applies it', async ({ page }) => {
  const { client } = await seed(page);
  await gotoHydrated(page, '/transactions');
  await navigateTo(page, 'Transactions');
  await page.getByRole('navigation', { name: 'Transactions' }).getByRole('link', { name: 'Automations' }).click();
  await expect(page).toHaveURL(/\/transactions\/automations$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Automations' })).toBeVisible();
  await expect(page.getByText('No automations yet. Create one to categorize imported transactions.')).toBeVisible();
  // One page is current in the section nav, and the sidebar marks the section.
  await expect(page.getByRole('navigation', { name: 'Transactions' }).locator('[aria-current]')).toHaveCount(1);

  await page.getByRole('button', { name: 'New automation' }).click();
  const dialog = page.getByRole('dialog', { name: 'New automation' });
  await dialog.getByRole('button', { name: 'Create automation' }).click();
  await expect(dialog.getByText('Enter a name.')).toBeVisible();
  await expect(dialog.getByText('Enter at least one keyword.')).toBeVisible();
  await expect(dialog.getByText('Pick a category.')).toBeVisible();

  await dialog.getByLabel('Name', { exact: true }).fill('Fuel');
  await dialog.getByLabel('Keywords, one per line').fill('fuel');
  await dialog.getByLabel('Action 1 category').selectOption({ label: 'Food & drinks' });
  await dialog.getByRole('button', { name: 'Add action' }).click();
  await dialog.getByLabel('Action 2 type').selectOption({ label: 'Set note' });
  await dialog.getByLabel('Note text').fill('auto');
  await dialog.getByRole('button', { name: 'Create automation' }).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole('row', { name: /Fuel/ });
  await expect(row).toContainText('Note contains "fuel" → Category: Food & drinks; Note: set to "auto"');
  await expect(row).toContainText('Matched 0 times');

  await importFuel(client);
  await gotoHydrated(page, '/transactions/automations');
  await expect(page.getByRole('row', { name: /Fuel/ })).toContainText('Matched 1 time');
  await gotoHydrated(page, '/transactions');
  // The second action replaced the note "Fuel stop" with "auto".
  await expect(page.getByRole('row', { name: /auto/ })).toContainText('Food & drinks');

  // Editing opens the stored values; turning it off keeps the row.
  await gotoHydrated(page, '/transactions/automations');
  await page.getByRole('button', { name: 'Edit automation Fuel' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit automation' });
  await expect(editor.getByLabel('Name', { exact: true })).toHaveValue('Fuel');
  await editor.getByLabel('Keywords, one per line').fill('fuel\npetrol');
  await editor.getByRole('button', { name: 'Save changes' }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole('row', { name: /Fuel/ })).toContainText('"fuel" or "petrol"');
  await page.getByRole('switch', { name: 'Enable automation Fuel' }).click();
  await expect(page.getByRole('switch', { name: 'Enable automation Fuel' })).not.toBeChecked();
});

test('moving an automation up changes which one wins', async ({ page }) => {
  const { client, food, fuelCosts } = await seed(page);
  await client.send('POST', '/api/transaction-automations', fuelBody('First', food));
  await client.send('POST', '/api/transaction-automations', fuelBody('Second', fuelCosts));
  await gotoHydrated(page, '/transactions/automations');
  await expect(page.getByRole('row').nth(1)).toContainText('First');

  await rowAction(page, 'automation Second', 'Move up');
  await expect(page.getByRole('row').nth(1)).toContainText('Second');
  await expect(page.getByRole('row').nth(2)).toContainText('First');

  await importFuel(client);
  await gotoHydrated(page, '/transactions/automations');
  await expect(page.getByRole('row', { name: /Second/ })).toContainText('Matched 1 time');
  await expect(page.getByRole('row', { name: /First/ })).toContainText('Matched 0 times');
});

test('deleting a category pauses the automation that names it, and editing it fixes that', async ({ page }) => {
  const { client, fuelCosts } = await seed(page);
  const target = fuelCosts;
  await client.send('POST', '/api/transaction-automations', fuelBody('Fuel', target));
  await client.send('DELETE', `/api/categories/${target}`);
  await gotoHydrated(page, '/transactions/automations');

  const row = page.getByRole('row', { name: /Fuel/ });
  await expect(row).toContainText('Paused');
  await expect(row).toContainText('Its category was deleted. Edit it to pick another.');
  await expect(row.getByRole('switch')).not.toBeChecked();
  await row.getByRole('switch').click();
  await expect(page.getByRole('alert')).toHaveText('Its category was deleted. Edit it to pick another.');

  await page.getByRole('button', { name: 'Edit automation Fuel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit automation' });
  await dialog.getByLabel('Action 1 category').selectOption({ label: 'Food & drinks' });
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Fuel/ })).not.toContainText('Paused');
  await expect(page.getByRole('switch', { name: 'Enable automation Fuel' })).toBeChecked();
});

test('deleting a tag pauses the automation that adds it, and saving the editor resumes it', async ({ page }) => {
  const { client } = await seed(page);
  const keep = (await client.send('POST', '/api/tags', { name: 'keep' })).id;
  const gone = (await client.send('POST', '/api/tags', { name: 'gone' })).id;
  await client.send('POST', '/api/transaction-automations', {
    name: 'Tagger',
    conditions: { match: 'all', items: [{ field: 'note', operator: 'contains_any', value: ['fuel'] }] },
    actions: [{ type: 'add_tags', tagIds: [keep, gone] }],
  });
  await client.send('DELETE', `/api/tags/${gone}`);
  await gotoHydrated(page, '/transactions/automations');

  const row = page.getByRole('row', { name: /Tagger/ });
  await expect(row).toContainText('Paused');
  await expect(row.getByRole('switch')).not.toBeChecked();

  await page.getByRole('button', { name: 'Edit automation Tagger' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit automation' });
  await expect(dialog.getByRole('checkbox', { name: 'keep' })).toBeChecked();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Tagger/ })).not.toContainText('Paused');
  await expect(page.getByRole('switch', { name: 'Enable automation Tagger' })).toBeChecked();
});

test('an automation is deleted after a confirmation', async ({ page }) => {
  const { client, food } = await seed(page);
  await client.send('POST', '/api/transaction-automations', fuelBody('Fuel', food));
  await gotoHydrated(page, '/transactions/automations');
  await rowAction(page, 'automation Fuel', 'Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete automation "Fuel"?' });
  await expect(dialog).toContainText('Transactions it already changed stay as they are.');
  await dialog.getByRole('button', { name: 'Delete automation' }).click();
  await expect(page.getByText('No automations yet. Create one to categorize imported transactions.')).toBeVisible();
});

for (const viewport of [
  { name: '1280', size: { width: 1280, height: 900 } },
  { name: '375', size: { width: 375, height: 812 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the automations page and its editor have no WCAG 2.2 AA violations at ${viewport.name} (${scheme})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport.size);
      await page.emulateMedia({ colorScheme: scheme });
      const { client, food } = await seed(page);
      await client.send('POST', '/api/transaction-automations', {
        ...fuelBody('A rather long automation name that has to wrap or truncate at a phone width', food),
        isEnabled: true,
      });
      await gotoHydrated(page, '/transactions/automations');
      await expect(page.getByRole('table', { name: 'Automations' })).toBeVisible();
      await expectNoViolations(page, 'automations list');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      await page.getByRole('button', { name: 'New automation' }).click();
      const dialog = page.getByRole('dialog', { name: 'New automation' });
      await dialog.getByRole('button', { name: 'Add condition' }).click();
      await dialog.getByLabel('Condition 2 field').selectOption({ label: 'Amount' });
      await dialog.getByLabel('Condition 2 operator').selectOption({ label: 'Between' });
      await dialog.getByRole('button', { name: 'Create automation' }).click();
      await expect(dialog.getByText('Enter both amounts.')).toBeVisible();
      await expectNoViolations(page, 'editor with errors');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}
