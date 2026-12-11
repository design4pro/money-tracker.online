import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';

import { at, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated, openNewTransaction, signUp, watchHydration } from './helpers';

/**
 * A printed amount: `Money` puts the sign before the code and a no-break space after it ("−USD 40.00"), which `\s`
 * matches.
 */
const FIGURE = /[A-Z]{3}\s\d/;

/**
 * Gives the signed-in user a base currency, a USD account (General) with 1,000, a 40 expense and a 300 income for
 * today, a budget line for the expense's category with 30 assigned this month (overspent) and a goal of 2,000 backed
 * by the whole account (63%). A credit card with a 100,000 limit holds a 123,456.78 Housing expense (over its limit),
 * so the spending table has an amount wider than its "••••". Two more goals: one past its target date with no
 * accounts, and one already reached before its target date. The card had a 10 income on the 1st of last month, so the
 * dashboard compares the month with the one before. Two monthly rules on the Wallet: one 3 days overdue, one due in 10
 * days. The data goes in through the API, since the screens that create it have their own specs.
 */
async function seed(page: Page): Promise<void> {
  async function send<T>(method: 'POST' | 'PUT', url: string, data: unknown): Promise<T> {
    const response = await page.request.fetch(url, { method, data });
    expect(response.ok(), `${method} ${url}: ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }
  await send('PUT', '/api/settings', { baseCurrencyCode: 'USD' });
  const account = await send<{ id: string }>('POST', '/api/accounts', {
    name: 'Wallet',
    currencyCode: 'USD',
    initialBalance: '1000',
  });
  const categories = (await (await page.request.get('/api/categories')).json()) as { id: string; name: string }[];
  const food = categories.find((category) => category.name === 'Food & drinks');
  const housing = categories.find((category) => category.name === 'Housing');
  expect(food, 'default category Food & drinks').toBeDefined();
  expect(housing, 'default category Housing').toBeDefined();
  const time = `${new Date().toISOString().slice(0, 10)}T12:00:00.000Z`;
  const transaction = { accountId: account.id, time };
  await send('POST', '/api/transactions', { ...transaction, type: 'expense', amount: '40', categoryId: food?.id });
  await send('POST', '/api/transactions', { ...transaction, type: 'income', amount: '300' });
  const line = await send<{ id: string }>('POST', '/api/budget/lines', { name: 'Food', categoryIds: [food?.id] });
  await send('PUT', `/api/budget/lines/${line.id}/assignments/${time.slice(0, 7)}`, { amount: '30' });
  const goal = await send<{ id: string }>('POST', '/api/goals', {
    name: 'Holiday',
    currencyCode: 'USD',
    targetAmount: '2000',
  });
  await send('PUT', `/api/goals/${goal.id}/accounts`, { accounts: [{ accountId: account.id, sharePercent: '100' }] });
  await send('POST', '/api/goals', {
    name: 'Bike',
    currencyCode: 'USD',
    targetAmount: '500',
    targetDate: '2020-01-31',
  });
  const savings = await send<{ id: string }>('POST', '/api/accounts', {
    name: 'Savings',
    currencyCode: 'USD',
    initialBalance: '500',
  });
  const laptop = await send<{ id: string }>('POST', '/api/goals', {
    name: 'Laptop',
    currencyCode: 'USD',
    targetAmount: '400',
    targetDate: '2030-06-30',
  });
  await send('PUT', `/api/goals/${laptop.id}/accounts`, { accounts: [{ accountId: savings.id, sharePercent: '100' }] });
  const card = await send<{ id: string }>('POST', '/api/accounts', {
    name: 'Card',
    category: 'credit-card',
    currencyCode: 'USD',
    initialBalance: '0',
    creditLimit: '100000',
  });
  await send('POST', '/api/transactions', {
    accountId: card.id,
    time,
    type: 'expense',
    amount: '123456.78',
    categoryId: housing?.id,
  });
  const now = new Date();
  const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  await send('POST', '/api/transactions', {
    accountId: card.id,
    time: `${lastMonth}T12:00:00.000Z`,
    type: 'income',
    amount: '10',
  });
  for (const [name, days] of [
    ['Gym', -3],
    ['Phone', 10],
  ] as const) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days));
    await send('POST', '/api/recurring', {
      name,
      accountId: account.id,
      type: 'expense',
      amount: '25',
      unit: 'month',
      startDate: start.toISOString().slice(0, 10),
    });
  }
}

/** Expects a region to show masked amounts and no figure. */
async function expectMasked(region: Locator): Promise<void> {
  await expect(region).toContainText('••••');
  await expect(region).not.toContainText(FIGURE);
}

async function sidebarCookie(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  return cookies.find((cookie) => cookie.name === 'mt_sidebar')?.value ?? '';
}

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('Hide amounts masks the sidebar and the page, survives a reload and shows them again', async ({ page }) => {
    await signUp(page);
    await seed(page);
    await gotoHydrated(page, '/dashboard');
    const main = page.locator('#main');
    const accounts = page.getByRole('navigation', { name: 'Accounts' });
    await expect(main).toContainText(FIGURE);

    const user = page.getByRole('navigation', { name: 'User' });
    await user.getByRole('button', { name: 'Hide amounts' }).click();
    await expect(user.getByRole('button', { name: 'Show amounts' })).toBeVisible();
    await expectMasked(accounts);
    await expectMasked(main);
    await expect(accounts.getByRole('button', { name: /^General/ })).toHaveAccessibleName(/amount hidden/);
    expect(await sidebarCookie(page)).toContain('ha%3A1');

    const hydration = watchHydration(page);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
    await expectMasked(accounts);
    await expectMasked(main);
    expect(hydration).toEqual([]);

    await user.getByRole('button', { name: 'Show amounts' }).click();
    await expect(user.getByRole('button', { name: 'Hide amounts' })).toBeVisible();
    await expect(main).toContainText(FIGURE);
    await expect(accounts).toContainText(FIGURE);
    await expect(main).not.toContainText('••••');
    expect(await sidebarCookie(page)).toContain('ha%3A0');
  });

  test('the server renders masked amounts on first paint', async ({ page, browser }) => {
    await signUp(page);
    await seed(page);
    await gotoHydrated(page, '/dashboard');
    await page.getByRole('button', { name: 'Hide amounts' }).click();
    await expect(page.getByRole('button', { name: 'Show amounts' })).toBeVisible();

    const context = await browser.newContext({
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
    });
    try {
      const noScript = await context.newPage();
      await noScript.goto('/dashboard');
      await expect(noScript.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
      await expectMasked(noScript.locator('#main'));
      await expectMasked(noScript.getByRole('navigation', { name: 'Accounts' }));
    } finally {
      await context.close();
    }
  });

  test('the error page in the shell keeps amounts hidden', async ({ page }) => {
    await signUp(page);
    await seed(page);
    await gotoHydrated(page, '/dashboard');
    await page.getByRole('button', { name: 'Hide amounts' }).click();
    await expect(page.getByRole('button', { name: 'Show amounts' })).toBeVisible();

    // The shell's data comes through server functions; with them failing, the next navigation shows the shell's error.
    await page.route('**/_serverFn/**', (route) => route.abort());
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Accounts' }).click();
    const main = page.locator('#main');
    await expect(main.getByRole('alert')).toBeVisible();
    // The shell's own error: no accounts section, and no email since the session did not load either.
    await expect(page.getByRole('navigation', { name: 'Accounts' })).toHaveCount(0);
    const user = page.getByRole('navigation', { name: 'User' });
    await expect(user.getByRole('button', { name: 'Account menu' })).toBeVisible();
    await expect(user.getByRole('button', { name: 'Show amounts' })).toBeVisible();
    await expect(main).not.toContainText(FIGURE);
  });

  test.describe('with one seeded user', () => {
    let auth: Cookie[] = [];

    // Signing up and seeding once per worker leaves each test with only its own pages to load.
    test.beforeAll(async ({ browser }) => {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await signUp(page);
        await seed(page);
        auth = await context.cookies();
      } finally {
        await context.close();
      }
    });

    test.beforeEach(async ({ context }) => {
      await context.addCookies(auth);
    });

    test('the chart tooltips are masked, and the fields stay usable', async ({ page }) => {
      await gotoHydrated(page, '/analytics');
      await page.getByRole('button', { name: 'Hide amounts' }).click();

      // The expense bar: next to the seeded 123,456.78 the income bar is under a pixel tall.
      const cashFlow = page.getByRole('img', { name: 'Income and expenses by month chart' });
      await cashFlow.locator('.recharts-bar-rectangle').last().hover();
      const tooltip = cashFlow.locator('.recharts-tooltip-wrapper');
      await expect(tooltip).toContainText('Income');
      await expectMasked(tooltip);
      // The total's node, the tallest of the money flow: the seeded spending exceeds the income, so no "Saved" node
      // shares its colour.
      const moneyFlow = page.getByRole('img', { name: 'Money flow chart' });
      await moneyFlow.locator('.recharts-sankey-node[fill="var(--color-chart-income)"]').hover();
      await expectMasked(moneyFlow.locator('.recharts-tooltip-wrapper'));
      await expectMasked(page.locator('#main'));

      // On Budget the "Assigned" field gives way to the masked amount.
      await gotoHydrated(page, '/budget');
      await expect(page.getByRole('row', { name: /^Food/ })).toBeVisible();
      await expect(page.getByLabel('Assigned for Food')).toHaveCount(0);

      const dialog = await openNewTransaction(page);
      const amount = dialog.getByLabel('Amount', { exact: true });
      await amount.fill('12.50');
      await expect(amount).toHaveValue('12.50');
    });

    test('the dashboard widgets, figures and tables stay in place when amounts are hidden', async ({ page }) => {
      const main = page.locator('#main');
      // The box of every widget, headline, figure, meter and Recurring badge slot, then the left edge and width of every
      // table cell, rounded to whole pixels.
      const cells = () =>
        main.evaluate((root) => {
          const round = (rect: DOMRect) => [rect.x, rect.y, rect.width, rect.height].map(Math.round);
          const boxes = [
            ...root.querySelectorAll(
              [
                '[data-widget]',
                '[data-widget] p:has(> [data-slot="money"])',
                '[data-widget] p:has(> .text-3xl)',
                'dd',
                '[data-widget] [data-slot="progress"]',
                '[data-slot="badge-slot"]',
              ].join(', '),
            ),
          ].map((element) => round(element.getBoundingClientRect()));
          const lists = [...root.querySelectorAll('table')].map((list) =>
            [...list.querySelectorAll('th, td')]
              // The sparklines' lists for screen readers hold amounts too, but take no room on the page.
              .filter((cell) => !cell.closest('.sr-only'))
              .map((cell) => cell.getBoundingClientRect())
              .filter((rect) => rect.width > 0)
              .map((rect) => [Math.round(rect.x), Math.round(rect.width)]),
          );
          return { boxes, lists };
        });
      const toggle = async (name: 'Hide amounts' | 'Show amounts', phone = false) => {
        if (phone) await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
        await page.getByRole('navigation', { name: 'User' }).getByRole('button', { name }).click();
        if (phone) {
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog', { name: 'Sidebar' })).toBeHidden();
        }
        await (name === 'Hide amounts' ? expect(main) : expect(main).not).toContainText('••••');
      };

      await gotoHydrated(page, '/dashboard');
      // Net worth, Latest transactions, Cash flow, Expenses structure, Categories watchlist, Recurring, Budget, Credit accounts and Balance
      // trend; Goals is a list.
      await expect(main.getByRole('table')).toHaveCount(9);
      const shown = await cells();
      // 10 widgets, 6 headlines, Cash flow's and Credit's 3 figures each, and at least a meter per widget with bars.
      expect(shown.boxes.length, 'widgets, headlines, figures and meters').toBeGreaterThanOrEqual(10 + 6 + 6 + 3);
      await toggle('Hide amounts');
      expect(await cells(), 'desktop').toEqual(shown);

      // On a phone the widgets stack, and the cash flow and spending tables are lists.
      await page.setViewportSize({ width: 375, height: 812 });
      const hidden = await cells();
      await toggle('Show amounts', true);
      expect(await cells(), 'phone').toEqual(hidden);

      // Four columns, with the ring beside the spending table. A fresh load, so the desktop sidebar is not still
      // sliding in from the phone layout.
      await page.setViewportSize({ width: 2560, height: 900 });
      await gotoHydrated(page, '/dashboard');
      const wide = await cells();
      await toggle('Hide amounts');
      expect(await cells(), 'wide').toEqual(wide);

      // On Analytics, on a wide screen the spending ring and table sit side by side.
      await page.setViewportSize({ width: 1920, height: 900 });
      await gotoHydrated(page, '/analytics');
      const ring = await main.getByRole('img', { name: 'Spending structure chart' }).boundingBox();
      const table = await main.getByRole('table', { name: 'Spending by category' }).boundingBox();
      expect(ring!.x + ring!.width, 'ring beside the table').toBeLessThan(table!.x);
      const analytics = await cells();
      await toggle('Show amounts');
      expect(await cells(), 'analytics').toEqual(analytics);
    });

    test('the hidden dashboard shows no figure, but keeps its percentages', async ({ page }) => {
      await gotoHydrated(page, '/dashboard');
      await page.getByRole('button', { name: 'Hide amounts' }).click();
      const main = page.locator('#main');
      await expectMasked(main);
      const expenses = page.getByRole('region', { name: 'Expenses structure', exact: true });
      await expectMasked(expenses.locator('[aria-hidden="true"]', { hasText: 'Total' }));
      const cashFlow = page.getByRole('region', { name: 'Cash flow', exact: true });
      await expect(cashFlow.getByText('vs previous month')).toBeVisible();
      await expect(cashFlow.locator('[data-slot="badge"]')).toHaveText(/^[+−]?[\d,]+(\.\d)?%$/);
      // The 123,456.78 Housing expense is far more than the 300 income.
      await expect(cashFlow.locator('dt:text-is("Saved") + dd')).toHaveText('−41,065.6%');

      // The words that would tell an amount go, and every bar is hidden; badges, dates and counts stay.
      await expect(main).not.toContainText(/overspent|over limit/i);
      const bars = main.locator('[data-widget] [data-slot="progress"]');
      expect(await bars.count(), 'meters on the dashboard').toBeGreaterThanOrEqual(5);
      for (const bar of await bars.all()) await expect(bar).not.toHaveAttribute('aria-valuenow');
      const credit = page.getByRole('region', { name: 'Credit utilization', exact: true });
      await expect(credit).toContainText('In use now••••share hidden');
      const recurring = page.getByRole('region', { name: 'Recurring', exact: true });
      await expect(recurring).toContainText(/\d payments · 1 overdue/);
      await expect(recurring.getByRole('row', { name: /Gym/ }).first()).toContainText('overdue');
      await expect(recurring.getByRole('row', { name: /Phone/ })).toContainText(/\d{1,2} \w{3} \d{4}/);
    });

    test('Goals hide the progress of every goal', async ({ page }) => {
      const main = page.locator('#main');
      // Hiding or showing amounts must leave every goal card as tall as it was.
      const heights = () =>
        main
          .locator('li [data-slot="card"]')
          .evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().height));
      await gotoHydrated(page, '/goals');
      const goal = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Holiday' }) });
      const bar = goal.getByRole('progressbar', { name: 'Progress of Holiday' });
      await expect(bar).toHaveAttribute('aria-valuenow', '63');
      await expect(goal).toContainText('63%');
      await expect(goal).toContainText('In progress');
      const late = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Bike' }) });
      await expect(late).toContainText('Past the target date');
      const desktop = await heights();

      await page.getByRole('button', { name: 'Hide amounts' }).click();
      await expectMasked(goal);
      await expect(goal).not.toContainText('%');
      await expect(goal).toContainText('Progress hidden');
      await expect(late).toContainText('Progress hiddenTarget');
      await expect(late).not.toContainText('Past the target date');
      await expect(bar).not.toHaveAttribute('aria-valuenow');
      await expect(bar).toHaveAttribute('aria-valuetext', 'progress hidden');
      await expect(bar.locator('[data-slot="progress-indicator"]')).toHaveAttribute('style', /translateX\(-100%\)/);
      expect(await heights(), 'desktop').toEqual(desktop);

      // Narrower cards wrap their lines. The reached goal with a target date (Laptop) reads "Nothing more needed" while
      // amounts show and "Needed each month: ••••" while hidden. The cards still keep their heights on a tablet and a phone.
      await page.setViewportSize({ width: 768, height: 900 });
      await gotoHydrated(page, '/goals');
      const tablet = await heights();
      await page.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Show amounts' }).click();
      await expect(main).not.toContainText('••••');
      await expect(
        page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Laptop' }) }),
      ).toContainText('Nothing more needed');
      expect(await heights(), 'tablet').toEqual(tablet);

      await page.setViewportSize({ width: 375, height: 812 });
      await gotoHydrated(page, '/goals');
      const phone = await heights();
      await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
      const sheet = page.getByRole('dialog', { name: 'Sidebar' });
      await sheet.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Hide amounts' }).click();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await expect(main).toContainText('••••');
      expect(await heights(), 'phone').toEqual(phone);
    });

    for (const pages of [
      [
        ['/accounts', 'Accounts'],
        ['/transactions', 'Transactions'],
      ],
      [
        ['/budget', 'Budget'],
        ['/goals', 'Goals'],
      ],
    ] as const) {
      test(`${pages.map(([, heading]) => heading).join(' and ')} are masked`, async ({ page }) => {
        await gotoHydrated(page, pages[0][0]);
        await page.getByRole('button', { name: 'Hide amounts' }).click();
        await expect(page.getByRole('button', { name: 'Show amounts' })).toBeVisible();
        for (const [path, heading] of pages) {
          await gotoHydrated(page, path);
          await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
          await expectMasked(page.locator('#main'));
        }
      });
    }
  });
});

test.describe('with 11-digit amounts', () => {
  let auth: Cookie[] = [];

  /**
   * Two USD accounts: Fortune with an 11-digit income and an 11-digit expense today, and Vault with an 11-digit balance.
   * A budget line over the expense has an 11-digit amount assigned, a monthly rule pays an 11-digit amount, and an
   * 11-digit goal with a target date is backed by Vault. Every figure is then as long as the layouts are built for:
   * "−USD 98,765,432,109.87".
   */
  test.beforeAll(async ({ browser }) => {
    ({ cookies: auth } = await sharedUser(browser, async (client) => {
      await setBaseCurrency(client);
      const fortune = await createAccount(client, 'Fortune', '0');
      const vault = await createAccount(client, 'Vault', '12345678901.23');
      const { Housing: housing } = await categoryIds(client);
      await createTransaction(client, { accountId: fortune, type: 'income', amount: '12345678901.23' });
      await createTransaction(client, { accountId: fortune, amount: '98765432109.87', categoryId: housing });
      const line = await client.send('POST', '/api/budget/lines', { name: 'Home', categoryIds: [housing] });
      await client.send('PUT', `/api/budget/lines/${line.id}/assignments/${at().slice(0, 7)}`, {
        amount: '12345678901.23',
      });
      await client.send('POST', '/api/recurring', {
        name: 'Mortgage',
        accountId: fortune,
        type: 'expense',
        amount: '98765432109.87',
        unit: 'month',
        startDate: at().slice(0, 10),
      });
      const goal = await client.send('POST', '/api/goals', {
        name: 'Island',
        currencyCode: 'USD',
        targetAmount: '98765432109.87',
        targetDate: '2031-12-31',
      });
      await client.send('PUT', `/api/goals/${goal.id}/accounts`, {
        accounts: [{ accountId: vault, sharePercent: '100' }],
      });
    }));
  });

  test.beforeEach(async ({ context }) => {
    await context.addCookies(auth);
  });

  /**
   * The position and size of every element in a region, rounded to whole pixels, by a tag each element gets the first
   * time it is measured, except the parts inside an amount or a share (whose text changes) and the progress bar's fill.
   * For each amount and share, its left and right edge, of which one must stay put; for an amount in Cash flow's In box
   * (`data-slot="in-box"`), also that box's left edge, where "••••" may start instead. And how far any amount reaches
   * past its cell or its box.
   */
  const layout = (region: Locator) =>
    region.evaluate((root) => {
      const skip = '[data-slot="money"] *, [data-slot="share"] *, [data-slot="progress-indicator"]';
      let next = Number(document.documentElement.dataset.boxNext ?? 0);
      const boxes: Record<string, number[]> = {};
      const starts: Record<string, number> = {};
      for (const element of root.querySelectorAll<HTMLElement>('*')) {
        if (element.matches(skip)) continue;
        element.dataset.box ??= String(next++);
        const rect = element.getBoundingClientRect();
        boxes[element.dataset.box] = element.matches('[data-slot="money"], [data-slot="share"]')
          ? [rect.left, rect.right].map(Math.round)
          : [rect.x, rect.y, rect.width, rect.height].map(Math.round);
        const inBox = element.matches('[data-slot="money"]') && element.closest('[data-slot="in-box"]');
        if (inBox) starts[element.dataset.box] = Math.round(inBox.getBoundingClientRect().left);
      }
      document.documentElement.dataset.boxNext = String(next);
      const spill = Math.max(
        0,
        // Amounts only screen readers get (Recurring's list of days) have no box on screen.
        ...[...root.querySelectorAll('[data-slot="money"]')]
          .filter((money) => !money.closest('.sr-only'))
          .map((money) => {
            let cell = money.closest('td, th') ?? money.parentElement;
            while (cell && getComputedStyle(cell).display === 'inline') cell = cell.parentElement;
            if (!cell) return 0;
            const inner = money.getBoundingClientRect();
            const outer = cell.getBoundingClientRect();
            return Math.round(Math.max(inner.right - outer.right, outer.left - inner.left));
          }),
      );
      return { boxes, starts, spill };
    });

  /**
   * Loads a page with amounts shown (`sidebar` gives the other pairs of `mt_sidebar`), measures a region, presses
   * Hide amounts (in the phone sheet below 768px) and measures it again. Every element that is there in both states
   * must keep its box; an amount may change width, so it counts as moved only when neither of its edges stays put
   * (nor, in Cash flow's In box, does it start at the box's left edge).
   * Elements that hiding removes on purpose (Budget's field, "≈", "overspent") have no box to compare.
   */
  async function expectSameLayout(
    page: Page,
    path: string,
    region: Locator,
    name: string,
    sidebar = '',
  ): Promise<void> {
    const value = ['ha:0', sidebar].filter(Boolean).join(',');
    await page.context().addCookies([{ name: 'mt_sidebar', value, url: test.info().project.use.baseURL! }]);
    await gotoHydrated(page, path);
    await expect(region).not.toContainText('••••');
    const shown = await layout(region);
    expect(shown.spill, `${name}: an amount reaches past its cell`).toBeLessThanOrEqual(0);

    if (page.viewportSize()!.width < 768) {
      await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
      const sheet = page.getByRole('dialog', { name: 'Sidebar' });
      await sheet.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Hide amounts' }).click();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
    } else {
      await page.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Hide amounts' }).click();
    }
    await expect(region).toContainText('••••');
    const hidden = await layout(region);
    const moved = Object.entries(shown.boxes).filter(([id, box]) => {
      const other = hidden.boxes[id];
      if (!other) return false;
      if (box.length !== 2) return box.some((v, i) => v !== other[i]);
      // An amount in Cash flow's In box may instead start, hidden, at that box's left edge (the box itself is compared
      // as an element of its own).
      const atBoxStart = id in hidden.starts && other[0] === hidden.starts[id];
      return box[0] !== other[0] && box[1] !== other[1] && !atBoxStart;
    });
    expect(moved, `${name}: elements that moved`).toEqual([]);
  }

  for (const width of [320, 375, 1440, 1920, 2560]) {
    test(`the dashboard keeps its layout at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const main = page.locator('#main');
      await expectSameLayout(page, '/dashboard', main, `dashboard at ${width}px`);
      // A widget's headline never goes below 14px.
      await page.context().addCookies([{ name: 'mt_sidebar', value: 'ha:0', url: page.url() }]);
      await gotoHydrated(page, '/dashboard');
      const sizes = await main
        .locator('[data-widget] p.text-3xl > [data-slot="money"]')
        .evaluateAll((figures) => figures.map((figure) => parseFloat(getComputedStyle(figure).fontSize)));
      // Net worth, Cash flow, Expenses structure, Recurring, Budget and Balance trend.
      expect(sizes).toHaveLength(6);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14);
    });
  }

  // One surface per test, at the narrowest phone and a wide screen.
  const SURFACES: { name: string; path: string; region: (page: Page) => Locator }[] = [
    {
      name: 'the expenses structure',
      path: '/analytics',
      region: (page) => page.getByRole('region', { name: 'Expenses structure' }),
    },
    { name: 'analytics', path: '/analytics', region: (page) => page.locator('#main') },
    { name: 'the accounts page', path: '/accounts', region: (page) => page.locator('#main') },
    { name: 'goals', path: '/goals', region: (page) => page.locator('#main') },
    { name: 'the budget', path: '/budget', region: (page) => page.locator('#main') },
    { name: 'recurring rules and upcoming payments', path: '/recurring', region: (page) => page.locator('#main') },
  ];
  for (const surface of SURFACES)
    for (const width of [320, 1440])
      test(`${surface.name} keeps its layout at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await expectSameLayout(page, surface.path, surface.region(page), `${surface.name} at ${width}px`);
      });

  for (const sidebar of [256, 320, 420])
    test(`the sidebar keeps its layout at ${sidebar}px wide`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      const region = page.locator('[data-sidebar="sidebar"]').first();
      await expectSameLayout(page, '/dashboard', region, `sidebar at ${sidebar}px`, `w:${sidebar}`);
    });

  test('a budget line keeps its height at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await expectSameLayout(page, '/budget', page.getByRole('row', { name: /^Home/ }), 'budget line');
  });

  test.describe('on a touch screen', () => {
    test.use({ hasTouch: true });

    // The widget headers' controls are 44px tall on touch.
    for (const width of [375, 1280])
      test(`the dashboard keeps its layout at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await expectSameLayout(page, '/dashboard', page.locator('#main'), `dashboard on touch at ${width}px`);
      });

    // A tablet with the sidebar open leaves the budget a list, where the Assigned field is 44px tall on touch.
    for (const width of [375, 768, 1024])
      test(`the budget list keeps its layout at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await expectSameLayout(page, '/budget', page.locator('#main'), `budget on touch at ${width}px`);
      });
  });

  for (const width of [375, 1280]) {
    test(`a transaction's amount cell keeps its place at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await expectSameLayout(page, '/transactions', page.getByRole('table', { name: 'Transactions' }), 'transactions');
    });
  }

  // The table at 1440px (Set ends where the total ends), the list at 375px and at 320px, where "Assigned" sits
  // above the field.
  for (const width of [320, 375, 1440])
    test(`the Assigned field shows a saved 11-digit amount in full at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.context().addCookies([{ name: 'mt_sidebar', value: 'ha:0', url: test.info().project.use.baseURL! }]);
      await gotoHydrated(page, '/budget');
      const row = page.getByRole('row', { name: /^Home/ });
      const field = row.getByRole('textbox', { name: 'Assigned for Home' });
      const figure = row.locator('form [data-slot="money"]');
      await expect(field).toHaveValue('12345678901.23');
      // At rest the saved amount shows grouped, whole, inside the field and at 12px or more.
      await expect(figure).toHaveText('12,345,678,901.23');
      const fits = await figure.evaluate((money) => {
        const input = money.closest('form')!.querySelector('input')!.getBoundingClientRect();
        const box = money.getBoundingClientRect();
        return {
          inside: box.left >= input.left && box.right <= input.right,
          size: parseFloat(getComputedStyle(money).fontSize),
          cut: money.scrollWidth > money.clientWidth,
        };
      });
      expect(fits).toEqual({ inside: true, size: expect.any(Number), cut: false });
      expect(fits.size).toBeGreaterThanOrEqual(12);
      if (width >= 1440) {
        const set = await row.getByRole('button', { name: 'Set Home' }).boundingBox();
        const total = await page.locator('tfoot [data-slot="money"]').first().boundingBox();
        expect(Math.round(set!.x + set!.width), 'Set ends where the total ends').toBe(
          Math.round(total!.x + total!.width),
        );
      }

      // Focused, the field shows its text, whole; typing a new amount keeps the typed text after leaving the field.
      await field.focus();
      await expect(figure).toBeHidden();
      const text = await field.evaluate((input) => ({
        whole: input.scrollWidth <= input.clientWidth,
        transition: getComputedStyle(input).transitionProperty,
      }));
      expect(text, 'the focused value is not cut, and only the ring animates').toEqual({
        whole: true,
        transition: 'box-shadow',
      });
      await page.keyboard.press('Tab');
      await expect(figure).toBeVisible();
      await field.fill('5');
      await page.keyboard.press('Tab');
      await expect(figure).toHaveCount(0);
      await expect(field).toHaveValue('5');
    });

  /**
   * Totals of 12 digits: two USD loans of −98,765,432,109.87 and a small EUR loan, so the Loans group's total is
   * "≈ −USD 197,530,864,220.82" (25 characters with "≈ "), and two General accounts of ±987,654,321,098.76.
   */
  test.describe('and 12-digit totals', () => {
    let big: Cookie[] = [];
    test.beforeAll(async ({ browser }) => {
      ({ cookies: big } = await sharedUser(browser, async (client) => {
        await setBaseCurrency(client);
        await client.send('PUT', '/api/settings/currencies', { codes: ['USD', 'EUR'] });
        await createAccount(client, 'Loan A', '-98765432109.87', { category: 'loan' });
        await createAccount(client, 'Loan B', '-98765432109.87', { category: 'loan' });
        await client.send('POST', '/api/accounts', {
          name: 'Loan C',
          category: 'loan',
          currencyCode: 'EUR',
          initialBalance: '-1.00',
          refInitialBalance: '-1.08',
        });
        await createAccount(client, 'Portfolio', '987654321098.76');
        await createAccount(client, 'Debt', '-987654321098.76');
      }));
    });

    test.beforeEach(async ({ context }) => {
      await context.addCookies(big);
    });

    for (const sidebar of [256, 320, 420])
      test(`sidebar totals stay in their boxes at ${sidebar}px wide`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        const region = page.locator('[data-sidebar="sidebar"]').first();
        await expectSameLayout(page, '/dashboard', region, `sidebar at ${sidebar}px`, `w:${sidebar}`);
      });

    for (const width of [320, 375, 1280])
      test(`12-digit balances stay in their boxes on the accounts page at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await expectSameLayout(page, '/accounts', page.locator('#main'), `accounts at ${width}px`);
        if (width >= 1280) return;
        // On a phone the name has the first line to itself, less the "…" button; the balance is on the second.
        const row = page.getByRole('row', { name: /^Portfolio/ });
        const name = await row.getByRole('cell').first().boundingBox();
        const balance = await row.locator('[data-slot="money"]').boundingBox();
        const box = await row.boundingBox();
        expect(name!.width, 'the name gets the row less the button').toBeGreaterThan(box!.width - 80);
        expect(balance!.y, 'the balance is under the name').toBeGreaterThanOrEqual(name!.y + name!.height);
      });
  });
});

test('on a phone the sheet footer has Hide amounts, and it masks the page', async ({ page }) => {
  await signUp(page);
  await seed(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoHydrated(page, '/dashboard');
  await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
  const sheet = page.getByRole('dialog', { name: 'Sidebar' });
  await expect(sheet).toBeVisible();
  await sheet.getByRole('navigation', { name: 'User' }).getByRole('button', { name: 'Hide amounts' }).click();
  await expect(sheet.getByRole('button', { name: 'Show amounts' })).toBeVisible();
  await expectMasked(sheet.getByRole('navigation', { name: 'Accounts' }));
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expectMasked(page.locator('#main'));
});

test('on a phone an overspent budget line hides "overspent" and its colour with the amounts', async ({ page }) => {
  await signUp(page);
  await seed(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoHydrated(page, '/budget');
  // The seeded line has nothing assigned and a 40 expense, so it is overspent.
  const food = page.getByRole('row', { name: /^Food/ });
  const over = food.getByText('overspent', { exact: true });
  const danger = food.locator('.text-destructive');
  await expect(over).toBeVisible();
  await expect(danger).toHaveCount(2);
  // The masked Assigned line is as tall as the field it replaces, so the row keeps its height.
  const height = async () => (await food.boundingBox())?.height;
  const shownHeight = await height();
  expect(shownHeight).toBeGreaterThan(0);

  const toggle = async (name: 'Hide amounts' | 'Show amounts') => {
    await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
    const sheet = page.getByRole('dialog', { name: 'Sidebar' });
    await sheet.getByRole('navigation', { name: 'User' }).getByRole('button', { name }).click();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  };

  await toggle('Hide amounts');
  await expectMasked(food);
  await expect(over).toHaveCount(0);
  await expect(danger).toHaveCount(0);
  expect(await height()).toBe(shownHeight);

  await toggle('Show amounts');
  await expect(over).toBeVisible();
  await expect(danger).toHaveCount(2);
});
