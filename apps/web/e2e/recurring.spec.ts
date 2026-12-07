import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, signUpByApi, type Api } from './api';
import { gotoHydrated, navigateTo, rowAction } from './helpers';

async function openRecurring(page: Page): Promise<void> {
  await gotoHydrated(page, '/recurring');
  await expect(page.getByRole('heading', { level: 1, name: 'Recurring' })).toBeVisible();
}

/** Signs up with Wallet (500) through the API; with `rule`, also a monthly 120 "Rent" from 31 Jan 2026. */
async function seed(page: Page, rule: boolean): Promise<{ client: Api; ruleId?: string }> {
  await signUpByApi(page);
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '500');
  if (!rule) return { client };
  const { id } = await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: '2026-01-31',
  });
  return { client, ruleId: id };
}

const rentRow = (page: Page) =>
  page.getByRole('table', { name: 'Recurring payments' }).getByRole('row', { name: /^Rent/ });

test('recurring payments ask for an account first', async ({ page }) => {
  await signUpByApi(page);
  await openRecurring(page);
  await expect(page.getByText(/Add an account first/)).toBeVisible();
});

test('a recurring payment is added through the form and listed as overdue among the upcoming payments', async ({
  page,
}) => {
  await seed(page, false);
  await openRecurring(page);
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();
  await page.getByLabel('Payment name').fill('Rent');
  await page.getByLabel('Payment amount').fill('120');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const row = rentRow(page);
  await expect(row).toContainText('Every month');
  await expect(row).toContainText('31 Jan 2026');
  await expect(row).toContainText('overdue');
  // The same rule is listed in the upcoming payments, overdue first.
  await expect(
    page.getByRole('table', { name: 'Upcoming recurring payments' }).getByRole('row', { name: /Rent/ }).first(),
  ).toContainText('31 Jan 2026');
});

test('a recurring payment is recorded as a transaction and moves to the next date, and Skip next skips one', async ({
  page,
}) => {
  await seed(page, true);
  await openRecurring(page);
  const row = rentRow(page);
  await expect(row).toContainText('31 Jan 2026');

  await page.getByRole('button', { name: 'Record recurring payment Rent' }).click();
  await expect(row).toContainText('28 Feb 2026');

  await rowAction(page, 'recurring payment Rent', 'Skip next');
  await expect(row).toContainText('31 Mar 2026');

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Rent/ })).toContainText('31 Jan 2026');
});

test('the transactions list marks the transaction that pays an occurrence', async ({ page }) => {
  await seed(page, true);
  await openRecurring(page);
  await page.getByRole('button', { name: 'Record recurring payment Rent' }).click();
  await expect(rentRow(page)).toContainText('28 Feb 2026');

  await navigateTo(page, 'Transactions');
  // The row holds the marker once per layout, so the copy on screen is the one to check.
  const marker = page
    .getByRole('row', { name: /Rent/ })
    .getByText('Recurring: Rent, 31 Jan 2026')
    .filter({ visible: true });
  await expect(marker).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(marker).toBeVisible();
});

test('a paused recurring payment offers Resume and has nothing upcoming', async ({ page }) => {
  await seed(page, true);
  await openRecurring(page);
  const row = rentRow(page);

  await rowAction(page, 'recurring payment Rent', 'Pause');
  await expect(row).toContainText('paused');
  await page.getByRole('button', { name: 'More actions for recurring payment Rent' }).click();
  await expect(page.getByRole('menuitem', { name: 'Resume' })).toBeVisible();
  await page.keyboard.press('Escape');
  // A paused rule has nothing upcoming.
  await expect(page.getByRole('table', { name: 'Upcoming recurring payments' })).toHaveCount(0);
});

test('a deleted recurring payment leaves its recorded transactions', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  await openRecurring(page);

  await rowAction(page, 'recurring payment Rent', 'Delete');
  const dialog = page.getByRole('dialog', { name: 'Delete recurring payment Rent?' });
  await expect(dialog).toContainText('Its 1 recorded or matched transaction is kept.');
  await dialog.getByRole('button', { name: 'Delete recurring payment' }).click();
  await expect(page.getByText('No recurring payments yet.')).toBeVisible();

  // The recorded transaction stays.
  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Rent/ })).toBeVisible();
});

test('Occurrences lists a rule’s history with the payment of a recorded one, 24 at a time', async ({ page }) => {
  const { client } = await seed(page, false);
  const accountId = await createAccount(client, 'Savings', '500');
  const { id } = await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: '2022-01-31',
  });
  // 25 skipped months, then February 2024 recorded: the next one is 31 Mar 2024.
  for (let month = 0; month < 25; month++) await client.send('POST', `/api/recurring/${id}/skip`);
  await client.send('POST', `/api/recurring/${id}/record`);
  await openRecurring(page);

  // By keyboard: the row's menu, then the item.
  const more = page.getByRole('button', { name: 'More actions for recurring payment Rent' });
  await more.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Occurrences' }).focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Occurrences of Rent' });
  const table = dialog.getByRole('table', { name: 'Occurrences of Rent' });
  const rows = table.locator('tbody').getByRole('row');
  await expect(rows).toHaveCount(24);
  await expect(rows.nth(0)).toContainText('31 Mar 2024');
  await expect(rows.nth(0)).toContainText('Overdue');
  await expect(rows.nth(1)).toContainText('29 Feb 2024');
  await expect(rows.nth(1)).toContainText('Paid');
  await expect(rows.nth(1)).toContainText('Savings');
  await expect(rows.nth(1)).toContainText('−USD 120.00');
  await expect(rows.nth(2)).toContainText('Not paid');

  await dialog.getByRole('button', { name: 'Show more' }).click();
  await expect(rows).toHaveCount(27);
  await expect(rows.nth(26)).toContainText('31 Jan 2022');
  // The button is gone with the last page, so focus moves to the first row it brought.
  await expect(dialog.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  await expect(rows.nth(24)).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(more).toBeFocused();
});

test('the next occurrence of a rule that has not started yet is due', async ({ page }) => {
  const { client } = await seed(page, false);
  const accountId = await createAccount(client, 'Savings', '500');
  await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: '2099-01-01',
  });
  await openRecurring(page);

  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  const rows = page.getByRole('table', { name: 'Occurrences of Rent' }).locator('tbody').getByRole('row');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('1 Jan 2099');
  await expect(rows).toContainText('Due');
});

test('a paid occurrence blocks an earlier end date and a type change, and both forms say why', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  await openRecurring(page);

  await rowAction(page, 'recurring payment Rent', 'Edit');
  await page.getByLabel('Last payment date').fill('2026-02-01');
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByRole('alert')).toContainText('1 occurrence after this date has a payment; unmatch it first');

  await navigateTo(page, 'Transactions');
  await page.getByRole('button', { name: 'Edit transaction Rent' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Edit transaction' });
  await dialog.getByLabel('Type').selectOption('income');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByRole('alert')).toContainText('unmatch it from its recurring payment first');
});

test('an occurrence is skipped, recorded and unmatched from the Occurrences dialog', async ({ page }) => {
  await seed(page, true);
  await openRecurring(page);
  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  const dialog = page.getByRole('dialog', { name: 'Occurrences of Rent' });
  const rows = dialog.getByRole('table', { name: 'Occurrences of Rent' }).locator('tbody').getByRole('row');
  await expect(rows).toHaveCount(1);

  await rowAction(page, 'occurrence 31 Jan 2026', 'Skip');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('28 Feb 2026');
  await expect(rows.nth(1)).toContainText('Not paid');

  await dialog.getByRole('button', { name: 'Record occurrence 31 Jan 2026' }).click();
  await expect(rows.nth(1)).toContainText('Paid');
  await expect(rows.nth(1)).toContainText('−USD 120.00');
  await expect(rows.nth(1)).toBeFocused();

  await dialog.getByRole('button', { name: 'Unmatch occurrence 31 Jan 2026' }).click();
  await expect(rows.nth(1)).toContainText('Not paid');

  // Recording the next one moves the rule on: the one after joins the list and the page behind follows.
  await rowAction(page, 'occurrence 28 Feb 2026', 'Record');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('31 Mar 2026');
  await page.keyboard.press('Escape');
  await expect(rentRow(page)).toContainText('31 Mar 2026');
});

test('an error of an occurrence action shows in the dialog', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  await openRecurring(page);
  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  const dialog = page.getByRole('dialog', { name: 'Occurrences of Rent' });
  await expect(dialog.getByRole('table', { name: 'Occurrences of Rent' })).toBeVisible();
  // Recorded elsewhere while the dialog is open.
  await client.send('POST', `/api/recurring/${ruleId}/record`);

  await rowAction(page, 'occurrence 31 Jan 2026', 'Record');

  await expect(dialog.getByRole('alert')).toContainText('already has a payment');
});

test('a paused recurring payment’s next occurrence is due, never overdue', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  await client.send('PATCH', `/api/recurring/${ruleId}`, { status: 'paused' });
  await openRecurring(page);

  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  const rows = page.getByRole('table', { name: 'Occurrences of Rent' }).locator('tbody').getByRole('row');
  await expect(rows).toContainText('Due');
  await expect(rows).not.toContainText('Overdue');
});

test('a long account name is cut short in the occurrences list on a phone', async ({ page }) => {
  const { client } = await seed(page, false);
  const name = 'Joint household savings for rent and utilities';
  const accountId = await createAccount(client, name, '500');
  const { id } = await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: '2026-01-31',
  });
  await client.send('POST', `/api/recurring/${id}/record`);
  await openRecurring(page);
  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  const paid = page.getByRole('dialog').locator('tbody').getByRole('row').filter({ hasText: 'Paid' });
  await expect(paid).toContainText(name);

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    // The cells are the day, status, payment, amount and actions; the edges are rounded to whole pixels.
    const layout = await paid.evaluate((row) => {
      const right = (element: Element) => Math.round(element.getBoundingClientRect().right);
      const [, status, , amount, actions] = row.children;
      const account = row.querySelector('[title]')!;
      return {
        rowRight: right(row),
        amountRight: right(amount!.firstElementChild!),
        statusRight: right(status!.firstElementChild!),
        actionsLeft: Math.round(actions!.firstElementChild!.getBoundingClientRect().left),
        accountCut: account.scrollWidth > account.clientWidth,
      };
    });
    expect(layout.amountRight, `amount inside the row at ${width}px`).toBeLessThanOrEqual(layout.rowRight);
    expect(layout.statusRight, `status clear of the actions at ${width}px`).toBeLessThanOrEqual(layout.actionsLeft);
    expect(layout.accountCut, `account name cut at ${width}px`).toBe(true);
    const badgeEnds = await page
      .getByRole('dialog')
      .locator('tbody td:nth-child(2) > *')
      .evaluateAll((badges) => badges.map((badge) => Math.round(badge.getBoundingClientRect().right)));
    expect(new Set(badgeEnds).size, `status badges end together at ${width}px`).toBe(1);
  }
});
