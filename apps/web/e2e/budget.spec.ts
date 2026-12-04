import { expect, test, type Page } from '@playwright/test';

import {
  api,
  categoryIds,
  createAccount,
  createTransaction,
  seedAssignedFood,
  setBaseCurrency,
  signUpByApi,
  type Api,
} from './api';
import { assignedShownAndHeld, gotoHydrated, openDialog, rowAction } from './helpers';

/** The month before a `YYYY-MM` month. */
function previousMonth(month: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, m - 2, 1)).toISOString().slice(0, 7);
}

/** Signs up with USD as the base currency, a Wallet of 500 and a 30 Food & drinks expense today. */
async function seedSpending(page: Page): Promise<{ client: Api; food: string }> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  const accountId = await createAccount(client, 'Wallet', '500');
  const food = (await categoryIds(client))['Food & drinks']!;
  await createTransaction(client, { accountId, amount: '30', categoryId: food });
  return { client, food };
}

async function openBudget(page: Page, month?: string): Promise<void> {
  await gotoHydrated(page, month ? `/budget?month=${month}` : '/budget');
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
}

test('a budget line added through the dialog counts the spending of its categories', async ({ page }) => {
  await seedSpending(page);
  await openBudget(page);
  await expect(page.getByText('No budget lines yet.')).toBeVisible();
  const line = await openDialog(page, page.getByRole('button', { name: 'Add line' }), 'Add budget line');
  await line.getByLabel('Line name').fill('Food');
  await line.getByRole('checkbox', { name: 'Food & drinks', exact: true }).check();
  await line.getByRole('button', { name: 'Add line' }).click();
  await expect(line).toBeHidden();
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 30.00');
});

test('an assignment below the spending shows the line over, and another month keeps its own', async ({ page }) => {
  const { client, food } = await seedSpending(page);
  await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [food] });
  await openBudget(page);
  const row = page.getByRole('row', { name: /^Food/ });
  await expect(row).toContainText('USD 30.00');

  await page.getByLabel('Assigned for Food').fill('20');
  await page.getByRole('button', { name: 'Set Food' }).click();
  await expect(row).toContainText('−USD 10.00');
  await expect(row).toContainText('overspent');

  // Another month has nothing spent and keeps its own assignment.
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0.00');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 0.00');
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('20.00');
});

test('the Assigned field shows the text a browser put back into it before hydration', async ({ page }) => {
  await seedAssignedFood(page);
  // Stands in for a browser restoring typed text on reload (Firefox does): the server-rendered field gets a new
  // value before React hydrates it, with no input event.
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      const field = document.querySelector<HTMLInputElement>('input[aria-label="Assigned for Food"]');
      if (!field) return;
      field.value = '777';
      observer.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
  await openBudget(page);
  const { held, shown } = await assignedShownAndHeld(page.getByLabel('Assigned for Food'));
  expect(shown, `what the field shows, holding "${held}"`).toBe(held);
});

test('Set keeps keyboard focus on the button it pressed', async ({ page }) => {
  await seedAssignedFood(page);
  await openBudget(page);
  await page.getByLabel('Assigned for Food').fill('20');
  const set = page.getByRole('button', { name: 'Set Food' });
  await set.click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('20.00');
  await expect(set).toBeEnabled();
  await expect(set).toBeFocused();
});

test('a budget line is deleted from its row menu', async ({ page }) => {
  const { client, food } = await seedSpending(page);
  await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [food] });
  await openBudget(page);
  await expect(page.getByRole('row', { name: /^Food/ })).toBeVisible();

  await rowAction(page, 'line Food', 'Delete');
  await page.getByRole('dialog', { name: 'Delete line Food?' }).getByRole('button', { name: 'Delete line' }).click();
  await expect(page.getByText('No budget lines yet.')).toBeVisible();
});

test('a line added with "Unspent amount only" carries the unspent amount to the next month', async ({ page }) => {
  await signUpByApi(page);
  await setBaseCurrency(api(page));
  await openBudget(page);
  const line = await openDialog(page, page.getByRole('button', { name: 'Add line' }), 'Add budget line');
  await line.getByLabel('Line name').fill('Food');
  await line.getByLabel('Carry over to the next month').selectOption({ label: 'Unspent amount only' });
  await line.getByRole('button', { name: 'Add line' }).click();
  await expect(line).toBeHidden();
  await expect(page.getByRole('row', { name: /^Food/ })).toBeVisible();

  // The month label changes once the new month is loaded; assigning earlier would still target the old month.
  const month = page.getByRole('navigation', { name: 'Month' }).locator('span');
  const thisMonth = await month.innerText();
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(month).not.toHaveText(thisMonth);
  await page.getByLabel('Assigned for Food').fill('80');
  await page.getByRole('button', { name: 'Set Food' }).click();
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 80.00');

  // The month after: nothing assigned yet, but the 80 unspent dollars arrive.
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0.00');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 80.00');
});

test('copying the previous month brings its assignments forward on top of the carried amount', async ({ page }) => {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client);
  const { id } = await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [], carry: 'floor' });
  const { month } = await client.get<{ month: string }>('/api/budget');
  await client.send('PUT', `/api/budget/lines/${id}/assignments/${previousMonth(month)}`, { amount: '80' });

  await openBudget(page, month);
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('0.00');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 80.00');

  await page.getByRole('button', { name: 'Copy previous month' }).click();
  await expect(page.getByRole('status')).toHaveText('Copied 1 assignment.');
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('80.00');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 160.00');
  await page.getByRole('button', { name: 'Copy previous month' }).click();
  await expect(page.getByRole('status')).toHaveText('Nothing to copy.');
});
