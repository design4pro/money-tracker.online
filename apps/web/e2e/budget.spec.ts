import AxeBuilder from '@axe-core/playwright';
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

test('the Assigned field shows at rest the digits it holds, decimals beyond the currency included', async ({
  page,
}) => {
  await seedAssignedFood(page, { amount: '1400.125', currency: 'PLN' });
  await openBudget(page);
  const field = page.getByLabel('Assigned for Food');
  const atRest = await assignedShownAndHeld(field);
  expect(atRest).toEqual({ held: '1400.125', shown: '1,400.125' });
  await field.focus();
  const focused = await assignedShownAndHeld(field);
  expect(focused).toEqual({ held: '1400.125', shown: '1400.125' });
  // Focus only drops the commas.
  expect(atRest.shown.replaceAll(',', '')).toBe(focused.shown);
  // Hydrated, the draft decides what shows, so the pre-hydration pattern is gone.
  await expect(field).not.toHaveAttribute('pattern');
});

// The table at 1440px, the list at 375px and at 320px, where "Assigned" sits above the field. The widest focused value
// (12 digits with 3 decimals), and a long run of decimals, wider a character than the 0.6em budget.
const LONG_ASSIGNED = [
  { amount: '987654321098.765', shown: '987,654,321,098.765', name: '12 digits with 3 decimals' },
  { amount: '123.12345678901234', shown: '123.12345678901234', name: '14 decimals' },
];
for (const { amount, shown, name } of LONG_ASSIGNED)
  for (const width of [320, 375, 1440])
    test(`the Assigned field shows ${name} whole at rest at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await seedAssignedFood(page, { amount, currency: 'PLN' });
      await openBudget(page);
      const figure = page.locator('form [data-slot="money"]');
      await expect(figure).toHaveText(shown);
      const fits = await figure.evaluate((money) => {
        const input = money.closest('form')!.querySelector('input')!.getBoundingClientRect();
        const box = money.getBoundingClientRect();
        return {
          inside: box.left >= input.left && box.right <= input.right,
          cut: money.scrollWidth > money.clientWidth,
          size: parseFloat(getComputedStyle(money).fontSize),
        };
      });
      expect(fits).toEqual({ inside: true, cut: false, size: expect.any(Number) });
      expect(fits.size).toBeGreaterThanOrEqual(12);
    });

test.describe('before the page hydrates', () => {
  test.use({ javaScriptEnabled: false });

  test('the Assigned field shows text typed into it instead of the saved figure', async ({ page }) => {
    await seedAssignedFood(page, { amount: '1400.125', currency: 'PLN' });
    await page.goto('/budget');
    const field = page.getByLabel('Assigned for Food');
    const figure = page.locator('form [data-slot="money"]');
    expect(await assignedShownAndHeld(field)).toEqual({ held: '1400.125', shown: '1,400.125' });

    await field.fill('777');
    await field.blur();
    expect(await assignedShownAndHeld(field)).toEqual({ held: '777', shown: '777' });
    await expect(figure).toBeHidden();
  });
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

test('Enter in the Assigned field sets the amount and keeps focus in the field', async ({ page }) => {
  await seedAssignedFood(page);
  await openBudget(page);
  const field = page.getByLabel('Assigned for Food');
  await field.fill('20');
  await field.press('Enter');
  await expect(field).toHaveValue('20.00');
  await expect(page.getByRole('button', { name: 'Set Food' })).toBeEnabled();
  await expect(field).toBeFocused();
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
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toHaveText('Copied 1 assignment.');
  await expect(page.getByLabel('Assigned for Food')).toHaveValue('80.00');
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 160.00');
  await page.getByRole('button', { name: 'Copy previous month' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'copy' })).toHaveText('Nothing to copy.');
});

/** "December 2026" for `2026-12`, as the page names a month. */
function monthName(month: string): string {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, m - 1, 1)),
  );
}

/** `seedSpending` plus a Food line counting Food & drinks, with 50 assigned this month. Returns the month. */
async function seedFoodLine(page: Page): Promise<{ client: Api; month: string; line: string }> {
  const { client, food } = await seedSpending(page);
  const { id } = await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [food] });
  const { month } = await client.get<{ month: string }>('/api/budget');
  await client.send('PUT', `/api/budget/lines/${id}/assignments/${month}`, { amount: '50' });
  return { client, month, line: id };
}

test('a group gathers its lines under a subtotal, and deleting it keeps the lines', async ({ page }) => {
  await seedFoodLine(page);
  await openBudget(page);
  const add = await openDialog(page, page.getByRole('button', { name: 'Add group' }), 'Add group');
  await add.getByLabel('Group name').fill('Everyday');
  await add.getByRole('button', { name: 'Add group' }).click();
  await expect(add).toBeHidden();
  const group = page.getByRole('row', { name: /^Everyday/ });
  await expect(group).toBeVisible();
  // The only line is outside the group, so it sits under "No group".
  await expect(page.getByRole('row', { name: /^No group/ })).toContainText('USD 30.00');

  await rowAction(page, 'line Food', 'Edit');
  const edit = page.getByRole('dialog', { name: 'Edit line Food' });
  await edit.getByLabel('Group').selectOption({ label: 'Everyday' });
  await edit.getByRole('button', { name: 'Save line' }).click();
  await expect(edit).toBeHidden();
  await expect(group).toContainText('USD 50.00');
  await expect(group).toContainText('USD 30.00');
  await expect(group).toContainText('USD 20.00');
  await expect(page.getByRole('row', { name: /^No group/ })).toHaveCount(0);

  await rowAction(page, 'group Everyday', 'Delete');
  const confirm = page.getByRole('dialog', { name: 'Delete group Everyday?' });
  await expect(confirm).toContainText('Its lines stay, without a group.');
  await confirm.getByRole('button', { name: 'Delete group' }).click();
  await expect(group).toHaveCount(0);
  await expect(page.getByRole('row', { name: /^Food/ })).toContainText('USD 20.00');
});

test("the overview's breakdown adds up to the table's total", async ({ page }) => {
  await seedFoodLine(page);
  await openBudget(page);
  const breakdown = page.getByRole('region', { name: 'Breakdown' });
  // Amounts carry a no-break space; the text matchers normalise it.
  await expect(breakdown.locator('dd').last()).toHaveText('USD 20.00');
  await expect(page.getByRole('row', { name: /^Total/ })).toContainText('USD 20.00');
  await expect(page.getByRole('region', { name: 'Spending pace' })).toContainText(/Day \d+ of \d+/);
});

test('a month note and a line note are saved and survive a reload', async ({ page }) => {
  const { month } = await seedFoodLine(page);
  const name = monthName(month);
  await openBudget(page);
  const monthNote = page.getByRole('textbox', { name: `Note for ${name}` });
  await monthNote.fill('Car insurance is due');
  await expect(page.getByText('20/1,000')).toBeVisible();
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(page.getByText('Note saved.')).toBeVisible();

  const row = page.getByRole('row', { name: /^Food/ });
  await expect(row.getByText('Note', { exact: true })).toHaveCount(0);
  await rowAction(page, 'line Food', `Note for ${name}`);
  const dialog = page.getByRole('dialog', { name: `Note for ${name}` });
  await dialog.getByLabel('Note').fill('Dinner with friends on the 20th');
  await dialog.getByRole('button', { name: 'Save note' }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByText('Note', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('textbox', { name: `Note for ${name}` })).toHaveValue('Car insurance is due');
  await expect(page.getByRole('row', { name: /^Food/ }).getByText('Note', { exact: true })).toBeVisible();
  await rowAction(page, 'line Food', `Note for ${name}`);
  await expect(page.getByRole('dialog', { name: `Note for ${name}` }).getByLabel('Note')).toHaveValue(
    'Dinner with friends on the 20th',
  );
});

/** Where a line's name and its badges sit, and whether each is cut. */
async function nameAndBadges(page: Page, name: string) {
  const title = page.locator(`tbody td span[title="${name}"]`);
  const badges = title.locator('xpath=ancestor::td[1]').locator('[data-slot="badge"]');
  await expect(badges).toHaveCount(2);
  const nameBox = await title.evaluate((element) => ({
    cut: element.scrollWidth > element.clientWidth,
    bottom: element.getBoundingClientRect().bottom,
    title: element.getAttribute('title'),
  }));
  const badgeBoxes = await badges.evaluateAll((elements) =>
    elements.map((element) => ({
      text: element.textContent,
      cut: element.scrollWidth > element.clientWidth,
      top: element.getBoundingClientRect().top,
    })),
  );
  return { name: nameBox, badges: badgeBoxes };
}

for (const width of [375, 1280])
  test(`a line's name is the last text to truncate, its badges below it, at ${width}px (DS1)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { client, month } = await seedFoodLine(page);
    const long = `Health & fitness, ${'gym membership and swimming pool '.repeat(4)}`.slice(0, 120);
    for (const name of ['Health & fitness', long]) {
      const { id } = await client.send('POST', '/api/budget/lines', { name, carry: 'signed' });
      await client.send('PUT', `/api/budget/lines/${id}/notes/${month}`, { note: 'Yearly pass in March' });
    }
    await openBudget(page);

    const short = await nameAndBadges(page, 'Health & fitness');
    expect(short.name.cut, 'the short name is whole').toBe(false);
    expect(short.badges.map((badge) => badge.text)).toEqual(['Carries unspent and overspent', 'Note']);
    for (const badge of short.badges) {
      expect(badge.cut, `${badge.text} is whole`).toBe(false);
      expect(badge.top, `${badge.text} sits below the name`).toBeGreaterThanOrEqual(short.name.bottom);
    }

    const cut = await nameAndBadges(page, long);
    expect(cut.name).toEqual({ cut: true, bottom: expect.any(Number), title: long });
    for (const badge of cut.badges) {
      expect(badge.cut, `${badge.text} is whole`).toBe(false);
      expect(badge.top, `${badge.text} sits below the name`).toBeGreaterThanOrEqual(cut.name.bottom);
    }
    // Nothing scrolls the page sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

for (const width of [375, 1280])
  test(`the overview, a group, both carry badges and both notes have no WCAG 2.2 AA violations at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { client, month, line } = await seedFoodLine(page);
    const group = await client.send<{ id: string }>('POST', '/api/budget/groups', { name: 'Everyday' });
    await client.send('PATCH', `/api/budget/lines/${line}`, { groupId: group.id, carry: 'signed' });
    await client.send('PUT', `/api/budget/lines/${line}/notes/${month}`, { note: 'Dinner on the 20th' });
    await client.send('PUT', `/api/budget/notes/${month}`, { note: 'Car insurance is due' });
    await client.send('POST', '/api/budget/lines', { name: 'Fun', carry: 'floor' });
    // Each scheme is set before the page loads, so no colour transition is running when axe measures contrast.
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await openBudget(page);
      await expect(page.getByRole('row', { name: /^Everyday/ })).toBeVisible();
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
            .map((animation) => animation.finished),
        ),
      );
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
        colorScheme,
      ).toEqual([]);
    }
  });
