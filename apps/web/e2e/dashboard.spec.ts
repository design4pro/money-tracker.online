import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';

import { at, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

/** The first day of last month (UTC), as `YYYY-MM-DD`. */
function firstOfLastMonth(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
}

/** The UTC day `days` from today, as `YYYY-MM-DD`. */
function daysFromToday(days: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
}

/** A tag longer than any badge shows in full. */
const LONG_TAG = 'reimbursable-for-the-company-trip-to-lisbon';

/** A goal's target date, the 30th of June next year. */
const TARGET = `${new Date().getUTCFullYear() + 1}-06-30`;

/**
 * USD as the base currency, a Wallet of 1,000 and Savings of 500. Today: a 40 Food & drinks expense at "Corner shop"
 * tagged "household" and `LONG_TAG`, a 300 income and a 100 transfer from Wallet to Savings. The 1st of last month: a 25 expense.
 * A credit card at −600 of a 1,000 limit and an overdraft at −450 of 500. This month's budget: "Food" (Food & drinks)
 * with 30, so the 40 expense is over it, and "Fun" with 100. A goal of 200 backed by 100 of Wallet. Two monthly rules:
 * "Phone" due tomorrow and "Gym" 3 days overdue.
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const wallet = await createAccount(client, 'Wallet', '1000');
    const savings = await createAccount(client, 'Savings', '500');
    const food = (await categoryIds(client))['Food & drinks'];
    const shop = await createTransaction(client, { accountId: wallet, amount: '40', categoryId: food });
    const payee = await client.send('POST', '/api/payees', { name: 'Corner shop' });
    await client.send('PUT', `/api/transactions/${shop}/payee`, { payeeId: payee.id });
    const tagIds: string[] = [];
    for (const name of ['household', LONG_TAG]) tagIds.push((await client.send('POST', '/api/tags', { name })).id);
    await client.send('PUT', `/api/transactions/${shop}/tags`, { tagIds });
    await createTransaction(client, { accountId: wallet, amount: '300', type: 'income' });
    await createTransaction(client, { accountId: wallet, amount: '25', day: firstOfLastMonth() });
    await client.send('POST', '/api/transfers', {
      fromAccountId: wallet,
      toAccountId: savings,
      fromAmount: '100',
      toAmount: '100',
      time: at(),
      note: null,
    });

    await client.send('POST', '/api/accounts', {
      name: 'Card',
      category: 'credit-card',
      currencyCode: 'USD',
      initialBalance: '-600',
      creditLimit: '1000',
    });
    await client.send('POST', '/api/accounts', {
      name: 'Overdraft',
      category: 'overdraft',
      currencyCode: 'USD',
      initialBalance: '-450',
      creditLimit: '500',
    });

    const { month } = await client.get<{ month: string }>('/api/budget');
    for (const [name, categoryIds, amount] of [
      ['Food', [food], '30'],
      ['Fun', [], '100'],
    ] as const) {
      const line = await client.send('POST', '/api/budget/lines', { name, categoryIds });
      await client.send('PUT', `/api/budget/lines/${line.id}/assignments/${month}`, { amount });
    }

    const goal = await client.send('POST', '/api/goals', {
      name: 'Bike',
      currencyCode: 'USD',
      targetAmount: '200',
      targetDate: TARGET,
    });
    await client.send('PUT', `/api/goals/${goal.id}/accounts`, {
      accounts: [{ accountId: wallet, fixedAmount: '100' }],
    });

    for (const [name, amount, days] of [
      ['Phone', '30', 1],
      ['Gym', '20', -3],
    ] as const) {
      await client.send('POST', '/api/recurring', {
        name,
        accountId: wallet,
        type: 'expense',
        amount,
        unit: 'month',
        interval: 1,
        startDate: daysFromToday(days),
      });
    }
  }));
});

/** Opens the dashboard as the seeded user. */
async function open(page: Page) {
  await page.context().addCookies(auth);
  await gotoHydrated(page, '/dashboard');
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

const widget = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

/** The figure (`dd`) after the term `name` in the Cash flow widget. */
const figure = (cashFlow: Locator, name: string) => cashFlow.locator(`dt:text-is("${name}") + dd`);

const monthRows = (page: Page) => page.getByRole('table', { name: 'Income and expenses by month' }).locator('tbody tr');

test('the four widgets show the month’s figures', async ({ page }) => {
  await open(page);
  await expect(widget(page, 'Net worth')).toContainText('USD 685.00');

  const cashFlow = widget(page, 'Cash flow');
  await expect(figure(cashFlow, 'Income')).toHaveText('+USD 300.00');
  await expect(figure(cashFlow, 'Expenses')).toHaveText('−USD 40.00');
  await expect(figure(cashFlow, 'Saved')).toHaveText('86.7%');
  await expect(cashFlow.getByText('vs previous month')).toBeVisible();
  await expect(monthRows(page)).toHaveCount(6);
  await expect(cashFlow.getByRole('radio', { name: '6 months' })).toHaveAttribute('data-state', 'on');

  const expenses = widget(page, 'Expenses structure');
  await expect(expenses).toContainText('USD 40.00');
  await expect(expenses.getByRole('row', { name: /Food & drinks\s*100%/ })).toBeVisible();

  const latest = widget(page, 'Latest transactions');
  await expect(latest.getByText('Most recent, all months')).toBeVisible();
  await expect(latest.getByRole('row', { name: /Corner shop/ })).toContainText('household');
  await expect(latest.getByRole('row', { name: /^Transfer/ })).toHaveCount(1);
});

test('Recurring, Budget, Goals and Credit utilization show their figures', async ({ page }) => {
  await open(page);

  const recurring = widget(page, 'Recurring');
  await expect(recurring.getByRole('img', { name: 'Going out by day, next 30 days' })).toBeVisible();
  const payments = recurring.getByRole('table', { name: 'Recurring payments in the next 30 days' });
  await expect(payments.getByRole('row', { name: /Gym/ }).first()).toContainText('overdue');
  await expect(payments.getByRole('row', { name: /Phone/ }).first()).toContainText('due soon');
  await expect(recurring).toContainText('1 overdue');

  const budget = widget(page, 'Budget');
  await expect(budget).toContainText('USD 90.00');
  const food = budget.getByRole('row', { name: /Food/ });
  await expect(food).toContainText('overspent');
  await expect(food).toContainText('−USD 10.00');
  await expect(food).toContainText('133.3%');

  const goals = widget(page, 'Goals');
  const bike = goals.getByRole('listitem').filter({ hasText: 'Bike' });
  await expect(bike).toContainText('50%');
  await expect(bike).toContainText('of USD 200.00');
  await expect(bike).toContainText(`Target 30 Jun ${TARGET.slice(0, 4)}`);

  const credit = widget(page, 'Credit utilization');
  await expect(credit).toContainText('In use now70%');
  const rows = credit.getByRole('table', { name: 'Credit accounts' }).getByRole('rowheader');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Overdraft');
  await expect(rows.nth(0)).toContainText('90%');
  await expect(rows.nth(1)).toContainText('Card');
  await expect(rows.nth(1)).toContainText('60%');
});

test('Budget follows the month; Recurring, Goals and Credit utilization stay on today', async ({ page }) => {
  await open(page);
  const others = ['Recurring', 'Goals', 'Credit utilization'];
  const before = await Promise.all(others.map((name) => widget(page, name).innerText()));

  await page.getByRole('link', { name: 'Previous month' }).click();
  const month = new Date(`${firstOfLastMonth()}T00:00:00Z`).toLocaleString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const budget = widget(page, 'Budget');
  await expect(budget).toContainText(`No budget for ${month}.`);
  await expect(budget.getByRole('link', { name: 'Open budget' })).toHaveAttribute(
    'href',
    `/budget?month=${firstOfLastMonth().slice(0, 7)}`,
  );
  expect(await Promise.all(others.map((name) => widget(page, name).innerText()))).toEqual(before);
});

test('12M is kept in the URL across a month switch and a reload', async ({ page }) => {
  await open(page);
  const cashFlow = widget(page, 'Cash flow');
  await cashFlow.getByRole('radio', { name: '12 months' }).click();
  await expect(page).toHaveURL(/months=12/);
  await expect(monthRows(page)).toHaveCount(12);
  await expect(cashFlow.getByRole('radio', { name: '12 months' })).toHaveAttribute('data-state', 'on');

  // Last month has the 25 expense, and a reload keeps 12M.
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/months=12/);
  await expect(widget(page, 'Expenses structure')).toContainText('USD 25.00');
  await page.reload();
  await expect(cashFlow.getByRole('radio', { name: '12 months' })).toHaveAttribute('data-state', 'on');
  await expect(monthRows(page)).toHaveCount(12);

  // The month before has nothing, but the net worth "Today" stays.
  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(page).toHaveURL(/months=12/);
  await expect(page.getByText('No spending this month.')).toBeVisible();
  await expect(widget(page, 'Net worth')).toContainText('USD 685.00');
});

test('switching 6M and 12M keeps the page where it is, with the focus on the toggle', async ({ page }) => {
  // On a phone Cash flow is far down the page.
  await page.setViewportSize({ width: 375, height: 700 });
  await open(page);
  const toggle = widget(page, 'Cash flow').getByRole('radio', { name: '12 months' });
  await toggle.scrollIntoViewIfNeeded();
  const scrolled = () => page.evaluate(() => window.scrollY + document.getElementById('main')!.scrollTop);
  const before = { scroll: await scrolled(), top: (await toggle.boundingBox())!.y };
  expect(before.scroll, 'the page is scrolled down to Cash flow').toBeGreaterThan(0);

  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/months=12/);
  await expect(monthRows(page)).toHaveCount(12);
  expect(await scrolled()).toBe(before.scroll);
  expect((await toggle.boundingBox())!.y).toBe(before.top);
  await expect(toggle).toBeFocused();
  await expect(toggle).toBeInViewport();

  const six = widget(page, 'Cash flow').getByRole('radio', { name: '6 months' });
  await page.keyboard.press('ArrowLeft');
  await expect(six).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page).not.toHaveURL(/months=12/);
  await expect(monthRows(page)).toHaveCount(6);
  expect(await scrolled()).toBe(before.scroll);
  await expect(six).toBeInViewport();
});

test('a row’s tag group opens a popover with every tag in full, and Esc returns focus to it', async ({ page }) => {
  await open(page);
  const latest = widget(page, 'Latest transactions');
  const tags = latest.getByRole('row', { name: /Corner shop/ }).getByRole('button');
  // At 1280px the line beside the amount is under 18rem, so the group is one count badge, named by what it shows.
  await expect(tags).toHaveAccessibleName('2 tags');
  // The widget's link, the table's scroll region, then the only tag group: one Tab stop per row with tags.
  await latest.getByRole('link', { name: 'Open transactions' }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(tags).toBeFocused();
  await page.keyboard.press('Enter');
  const popover = page.getByRole('dialog', { name: 'Tags of Corner shop' });
  // Both tags, in whatever order the API gives them (the row's badges follow the same order).
  await expect
    .poll(async () => (await popover.getByRole('listitem').allTextContents()).sort())
    .toEqual(['household', LONG_TAG]);
  // The long tag is shown whole, inside the window.
  const box = (await popover.getByText(LONG_TAG).boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden();
  await expect(tags).toBeFocused();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 800 } });

  /** A user whose newest line, the table's first row, has tags: a 12 expense tagged `LONG_TAG` and "household". */
  let tagged: Cookie[] = [];
  test.beforeAll(async ({ browser }) => {
    ({ cookies: tagged } = await sharedUser(browser, async (client) => {
      await setBaseCurrency(client);
      const wallet = await createAccount(client, 'Wallet', '100');
      await createTransaction(client, { accountId: wallet, amount: '5', day: daysFromToday(-1) });
      const newest = await createTransaction(client, { accountId: wallet, amount: '12', note: 'Taxi' });
      const tagIds: string[] = [];
      for (const name of [LONG_TAG, 'household']) tagIds.push((await client.send('POST', '/api/tags', { name })).id);
      await client.send('PUT', `/api/transactions/${newest}/tags`, { tagIds });
    }));
  });

  test('the first row’s tag group takes taps over its whole 44px target, its top edge included', async ({ page }) => {
    await page.context().addCookies(tagged);
    await gotoHydrated(page, '/dashboard');
    const rows = widget(page, 'Latest transactions')
      .getByRole('table', { name: 'Newest transactions' })
      .locator('tbody tr');
    await expect(rows.first()).toContainText('Taxi');
    const tags = rows.first().getByRole('button');
    await tags.scrollIntoViewIfNeeded();
    // The target is the button's `::after`, centred on it: its top edge sits 13px above the badge, over the gap
    // between the table and the line above it.
    const target = await tags.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const after = getComputedStyle(button, '::after');
      const height = parseFloat(after.height);
      const top = box.top + parseFloat(after.top) - height / 2;
      const x = box.left + box.width / 2;
      const missed: number[] = [];
      for (let y = top + 0.5; y < top + height; y += 1) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || !button.contains(hit)) missed.push(Math.floor(y - top));
      }
      return { x, top, height, missed };
    });
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.missed, 'rows of the target that a tap misses').toEqual([]);
    await page.touchscreen.tap(target.x, target.top + 1);
    await expect(page.getByRole('dialog', { name: 'Tags of Taxi' }).getByRole('listitem')).toHaveCount(2);
  });
});

test.describe('Recurring with long account names', () => {
  /** A rule on each account, so both captions show; the EUR one has no exchange rate in local D1. */
  const CAPTIONS = [
    'Joint household account with Marek for bills, repairs, school trips and holidays 2027-2028',
    'Holiday savings for the Lisbon trip with the whole family · no exchange rate',
  ];
  let longNames: Cookie[] = [];
  test.beforeAll(async ({ browser }) => {
    ({ cookies: longNames } = await sharedUser(browser, async (client) => {
      await setBaseCurrency(client);
      const joint = await createAccount(client, CAPTIONS[0]!, '1000');
      const lisbon = await createAccount(client, 'Holiday savings for the Lisbon trip with the whole family', '0', {
        currencyCode: 'EUR',
      });
      for (const [name, accountId, days] of [
        ['Shared bills', joint, 2],
        ['Flat cleaning', lisbon, 4],
      ] as const) {
        await client.send('POST', '/api/recurring', {
          name,
          accountId,
          type: 'expense',
          amount: '60',
          unit: 'month',
          interval: 1,
          startDate: daysFromToday(days),
        });
      }
    }));
  });

  for (const width of [320, 1280]) {
    test(`at ${width}px the account captions wrap, whole, and the table does not scroll sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.context().addCookies(longNames);
      await gotoHydrated(page, '/dashboard');
      const table = widget(page, 'Recurring').getByRole('table', { name: 'Recurring payments in the next 30 days' });
      await expect(table.locator('tbody tr')).toHaveCount(2);
      const wrapper = page.getByRole('region', { name: 'Recurring payments in the next 30 days' });
      const sideways = await wrapper.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(sideways, 'the table scrolls sideways by').toBeLessThanOrEqual(0);
      const frame = (await wrapper.boundingBox())!;
      for (const text of CAPTIONS) {
        const caption = table.getByText(text, { exact: true });
        await expect(caption).toBeVisible();
        // The whole text is inside its box (nothing cut off on the right), and the box inside the table's.
        expect(await caption.evaluate((el) => el.scrollWidth - el.clientWidth), `${text}: cut by`).toBeLessThanOrEqual(
          0,
        );
        const box = (await caption.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(frame.x);
        expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5);
        expect(box.height, `${text}: wraps onto more than one line`).toBeGreaterThan(20);
      }
    });
  }
});

test('the widget links open Transactions and the month on Analytics', async ({ page }) => {
  await open(page);
  await widget(page, 'Latest transactions').getByRole('link', { name: 'Open transactions' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Transactions' })).toBeVisible();

  await page.goBack();
  await widget(page, 'Cash flow').getByRole('link', { name: 'Open analytics' }).click();
  await expect(page).toHaveURL(/\/analytics\?month=\d{4}-\d{2}$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();
});

test('the Recurring, Budget, Goals and Credit utilization links open their pages', async ({ page }) => {
  await open(page);
  for (const [name, link, url, heading] of [
    ['Recurring', 'Open recurring', /\/recurring$/, 'Recurring'],
    ['Budget', 'Open budget', /\/budget\?month=\d{4}-\d{2}$/, 'Budget'],
    ['Goals', 'Open goals', /\/goals$/, 'Goals'],
    ['Credit utilization', 'Open accounts', /\/accounts$/, 'Accounts'],
  ] as const) {
    await widget(page, name).getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  }
});

test('without an account the dashboard asks for one first', async ({ browser, context, page }) => {
  const { cookies } = await sharedUser(browser, (client) => setBaseCurrency(client));
  await context.clearCookies();
  await context.addCookies(cookies);
  await gotoHydrated(page, '/dashboard');
  await expect(page.getByText('Add an account first to see your dashboard.')).toBeVisible();
  await expect(page.locator('[data-widget]')).toHaveCount(0);
});
