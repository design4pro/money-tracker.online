import { expect, test, type Page } from '@playwright/test';

import { api, createAccount, seedSampleData, setBaseCurrency, signUpByApi, type Api } from './api';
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
  await page.getByLabel('Kind').selectOption('Bill');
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
  // The chosen kind was stored.
  await rowAction(page, 'recurring payment Rent', 'Edit');
  await expect(page.getByRole('heading', { name: 'Edit recurring payment Rent' })).toBeVisible();
  await expect(page.getByLabel('Kind')).toHaveValue('bill');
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

  await rowAction(page, 'occurrence 31 Jan 2026', 'Record');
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

test('a transaction entered by hand is matched to an occurrence from the picker', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  const accountId = (await client.get<{ id: string }[]>('/api/accounts'))[0]!.id;
  const savings = await createAccount(client, 'Savings', '500');
  await client.send('POST', `/api/recurring/${ruleId}/record`);
  const add = (note: string, time: string, account = accountId) =>
    client.send('POST', '/api/transactions', { accountId: account, type: 'expense', amount: '125', time, note });
  await add('Paid by hand', '2026-03-02T10:00:00.000Z');
  await add('From savings', '2026-03-03T10:00:00.000Z', savings);
  await add('Long before', '2026-01-05T10:00:00.000Z');
  await openRecurring(page);
  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  const occurrences = page.getByRole('dialog', { name: 'Occurrences of Rent' });
  const rows = occurrences.getByRole('table', { name: 'Occurrences of Rent' }).locator('tbody').getByRole('row');

  await rowAction(page, 'occurrence 28 Feb 2026', 'Match');
  const picker = page.getByRole('dialog', { name: 'Match a transaction' });
  const choices = picker.getByRole('list', { name: 'Transactions to match' }).getByRole('button');
  // 14 days either side of the occurrence, on the rule's account.
  await expect(picker.getByLabel('Account')).toHaveValue(accountId);
  await expect(picker.getByLabel('From', { exact: true })).toHaveValue('2026-02-14');
  await expect(picker.getByLabel('To', { exact: true })).toHaveValue('2026-03-14');
  await expect(choices).toHaveCount(1);
  await expect(choices).toContainText('Paid by hand');

  await picker.getByLabel('Account').selectOption({ label: 'All accounts' });
  await expect(choices).toHaveCount(2);
  await expect(choices.first()).toContainText('From savings');
  await picker.getByLabel('From', { exact: true }).fill('2026-01-01');
  await expect(choices).toHaveCount(4);
  const paying = choices.filter({ hasText: 'Pays Rent, 31 Jan 2026' });
  await expect(paying).toBeDisabled();
  await picker.getByLabel('Search notes').fill('hand');
  await expect(choices).toHaveCount(1);

  // By keyboard.
  await choices.focus();
  await page.keyboard.press('Enter');
  await expect(picker).toBeHidden();
  await expect(rows.nth(1)).toContainText('28 Feb 2026');
  await expect(rows.nth(1)).toContainText('Paid');
  await expect(rows.nth(1)).toContainText('−USD 125.00');
  await expect(rows.nth(1)).toBeFocused();
  await expect(rows.nth(0)).toContainText('31 Mar 2026');
  await page.keyboard.press('Escape');
  await expect(rentRow(page)).toContainText('31 Mar 2026');

  await navigateTo(page, 'Transactions');
  await expect(
    page
      .getByRole('row', { name: /Paid by hand/ })
      .getByText('Recurring: Rent, 28 Feb 2026')
      .filter({ visible: true }),
  ).toBeVisible();
});

test('the picker shows why a match was refused and gives focus back when closed', async ({ page }) => {
  const { client, ruleId } = await seed(page, true);
  const accountId = (await client.get<{ id: string }[]>('/api/accounts'))[0]!.id;
  await client.send('POST', '/api/transactions', {
    accountId,
    type: 'expense',
    amount: '120',
    time: '2026-01-30T10:00:00.000Z',
    note: 'Paid by hand',
  });
  await openRecurring(page);
  await rowAction(page, 'recurring payment Rent', 'Occurrences');
  await rowAction(page, 'occurrence 31 Jan 2026', 'Match');
  const picker = page.getByRole('dialog', { name: 'Match a transaction' });
  const choice = picker.getByRole('button', { name: /Paid by hand/ });
  await expect(choice).toBeVisible();
  // Recorded elsewhere while the picker is open.
  await client.send('POST', `/api/recurring/${ruleId}/record`);

  await choice.click();
  await expect(picker.getByRole('alert')).toContainText('already has a payment');

  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  await expect(page.getByRole('dialog', { name: 'Occurrences of Rent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'More actions for occurrence 31 Jan 2026' })).toBeFocused();
});

test('the picker fits a phone with long names and loads 50 transactions at a time', async ({ page }) => {
  const { client } = await seed(page, false);
  const account = 'Joint household savings for rent and utilities';
  const accountId = await createAccount(client, account, '500');
  const name = 'Rent of the apartment on Marszalkowskastreetwithoutanybreak';
  const { id } = await client.send('POST', '/api/recurring', {
    name,
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: '2026-01-31',
  });
  await client.send('POST', `/api/recurring/${id}/record`);
  for (let i = 0; i < 50; i++) {
    await client.send('POST', '/api/transactions', {
      accountId,
      type: 'expense',
      amount: '98765432109.87',
      time: '2026-02-20T10:00:00.000Z',
      note: `Bankreferencewithoutanybreak${'0123456789'.repeat(6)}`,
    });
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await openRecurring(page);
  await rowAction(page, `recurring payment ${name}`, 'Occurrences');
  await rowAction(page, 'occurrence 28 Feb 2026', 'Match');
  const picker = page.getByRole('dialog', { name: 'Match a transaction' });
  await picker.getByLabel('From', { exact: true }).fill('2026-01-01');
  const choices = picker.getByRole('list', { name: 'Transactions to match' }).getByRole('button');
  await expect(choices).toHaveCount(50);
  await expect(picker.getByRole('status')).toHaveText('50 transactions, more to load');
  await picker.getByRole('button', { name: 'Show more' }).click();
  await expect(choices).toHaveCount(51);
  await expect(choices.last()).toContainText(`Pays ${name}, 31 Jan 2026`);

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    const overflow = await picker.evaluate((dialog) => {
      const edge = dialog.getBoundingClientRect().right;
      return {
        sideways: dialog.scrollWidth - dialog.clientWidth,
        outside: [...dialog.querySelectorAll('input, select, li button, li [data-slot="money"]')].filter(
          (element) => element.getBoundingClientRect().right > edge,
        ).length,
      };
    });
    expect(overflow, `nothing past the picker's edge at ${width}px`).toEqual({ sideways: 0, outside: 0 });

    // The account is what tells two same-amount rows apart, so it and the note wrap; the date stays whole.
    const caption = choices.first().locator('time').locator('..');
    await expect(caption).toHaveText(`20 Feb 2026 · ${account}`);
    const text = await choices.first().evaluate((row) => {
      const cut = (element: Element) =>
        element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight;
      const time = row.querySelector('time')!;
      return {
        noteCut: cut(row.firstElementChild!),
        captionCut: cut(time.parentElement!),
        dateLines: time.getClientRects().length,
      };
    });
    expect(text, `note and account readable at ${width}px`).toEqual({
      noteCut: false,
      captionCut: false,
      dateLines: 1,
    });
  }
});

test('an installment is added by its number of payments, which cannot drop below those paid', async ({ page }) => {
  const { client } = await seed(page, false);
  await openRecurring(page);
  await page.getByLabel('Payment name').fill('Rent');
  await page.getByLabel('Payment amount').fill('120');
  await page.getByLabel('Kind').selectOption('Installment');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByLabel('Number of payments').fill('12');
  await page.getByRole('button', { name: 'Add payment' }).click();
  await expect(rentRow(page)).toContainText('31 Jan 2026');
  await expect(rentRow(page)).toContainText('Installment');
  await expect(rentRow(page)).toContainText('0 of 12 paid');
  const [rule] = await client.get<[{ id: string }]>('/api/recurring');
  expect(rule).toMatchObject({ kind: 'installment', endDate: '2026-12-31', occurrenceTotal: 12 });

  await client.send('POST', `/api/recurring/${rule.id}/record`);
  await client.send('POST', `/api/recurring/${rule.id}/record`);
  await openRecurring(page);
  await rowAction(page, 'recurring payment Rent', 'Edit');
  const payments = page.getByLabel('Number of payments');
  await expect(payments).toHaveValue('12');
  await expect(payments).toHaveAttribute('min', '2');
});

test('the kind filter narrows both lists and fits a 320px screen', async ({ page }) => {
  await seed(page, true);
  await page.setViewportSize({ width: 320, height: 720 });
  await openRecurring(page);
  const filter = page.getByRole('radiogroup', { name: 'Show recurring payments' });
  const upcoming = page.getByRole('table', { name: 'Upcoming recurring payments' });

  // Rent is a subscription, the default kind.
  await filter.getByRole('radio', { name: 'Bills' }).click();
  await expect(page.getByText('No bills.')).toBeVisible();
  await expect(upcoming).toHaveCount(0);
  await expect(page.getByText(/Nothing is due/)).toHaveCount(0);
  await filter.getByRole('radio', { name: 'Subscriptions' }).click();
  await expect(rentRow(page)).toBeVisible();
  await expect(upcoming.getByRole('row', { name: /Rent/ }).first()).toContainText('Subscription');

  const last = await filter.getByRole('radio', { name: 'Installments' }).boundingBox();
  expect(last!.x + last!.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('a variable bill is recorded at the amount typed over its estimate', async ({ page }) => {
  await seed(page, false);
  await openRecurring(page);
  await page.getByLabel('Payment name').fill('Power');
  await page.getByLabel('Kind').selectOption('Bill');
  await page.getByRole('checkbox', { name: 'Amount varies' }).check();
  await expect(page.getByRole('checkbox', { name: 'Record automatically when due' })).toBeDisabled();
  await page.getByLabel('Estimated amount').fill('40');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const row = page.getByRole('table', { name: 'Recurring payments' }).getByRole('row', { name: /^Power/ });
  await expect(row).toContainText('31 Jan 2026');
  await expect(
    page.getByRole('table', { name: 'Upcoming recurring payments' }).getByRole('row', { name: /Power/ }).first(),
  ).toContainText('Estimated');

  await page.getByRole('button', { name: 'Record recurring payment Power' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record Power' });
  const amount = dialog.getByRole('textbox', { name: 'Amount (USD)' });
  await expect(amount).toHaveValue('40.00');
  await amount.fill('55.20');
  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('28 Feb 2026');

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Power/ })).toContainText('55.20');
});

test('a USD plan paid from a PLN account is recorded at the previewed amount', async ({ page, browser }) => {
  // Seeding a ledger, here a throwaway user's, is what stores the fixture exchange rates.
  const throwaway = await browser.newContext();
  await signUpByApi(throwaway);
  await seedSampleData(throwaway);
  await throwaway.close();
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'PLN');
  await createAccount(client, 'Card', '1000', { currencyCode: 'PLN' });
  await openRecurring(page);
  await page.getByLabel('Payment name').fill('Streaming');
  await page.getByLabel('Payment amount').fill('12');
  await expect(page.getByLabel('Currency')).toHaveValue('PLN');
  await page.getByLabel('Currency').selectOption('USD');
  await page.getByLabel('First payment date').fill('2026-01-31');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const row = page.getByRole('table', { name: 'Recurring payments' }).getByRole('row', { name: /^Streaming/ });
  await expect(row).toContainText(/USD\s12\.00/);

  await page.getByRole('button', { name: 'Record recurring payment Streaming' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record Streaming' });
  const amount = dialog.getByRole('textbox', { name: 'Amount (PLN)' });
  await expect(amount).toHaveAccessibleDescription('Converted at the rate of 31 Jan 2026.');
  await expect(amount).toHaveValue(/^\d{2}\.\d{2}$/);
  const previewed = await amount.inputValue();
  await dialog.getByRole('button', { name: 'Record payment' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('28 Feb 2026');

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Streaming/ })).toContainText(previewed);
});

test('a suggestion found in the history is dismissed, and another is added from the prefilled form', async ({
  page,
}) => {
  const { client } = await seed(page, false);
  const [account] = await client.get<[{ id: string }]>('/api/accounts');
  // Two monthly series, on the 10th of each of the last four months.
  const now = new Date();
  for (let monthsAgo = 4; monthsAgo >= 1; monthsAgo--) {
    const time = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - monthsAgo, 10, 12)).toISOString();
    for (const [note, amount] of [
      ['Netflix', '15.99'],
      ['City gym', '40'],
    ]) {
      await client.send('POST', '/api/transactions', { accountId: account.id, type: 'expense', amount, note, time });
    }
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await openRecurring(page);
  const suggestions = page.getByRole('region', { name: 'Suggested recurring payments' });
  await expect(suggestions.getByRole('row', { name: /City gym/ })).toContainText('Every month · Seen 4 times');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({ width: 1280, height: 900 });

  // By keyboard.
  await suggestions.getByRole('button', { name: 'Dismiss suggestion City gym' }).focus();
  await page.keyboard.press('Enter');
  await expect(suggestions.getByRole('row', { name: /City gym/ })).toHaveCount(0);

  await suggestions.getByRole('button', { name: 'Add suggestion Netflix' }).click();
  await expect(page.getByLabel('Payment name')).toHaveValue('Netflix');
  await expect(page.getByLabel('Payment name')).toBeFocused();
  await expect(page.getByLabel('Payment amount')).toHaveValue(/^15\.99/);
  await expect(page.getByLabel('Kind')).toHaveValue('subscription');
  await page.getByRole('button', { name: 'Add payment' }).click();

  const rules = page.getByRole('table', { name: 'Recurring payments', exact: true });
  await expect(rules.getByRole('row', { name: /^Netflix/ })).toBeVisible();
  await expect(suggestions).toHaveCount(0);
  // Neither comes back.
  await openRecurring(page);
  await expect(rules).toBeVisible();
  await expect(suggestions).toHaveCount(0);
});
