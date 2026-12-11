import { expect, test, type Cookie, type Page } from '@playwright/test';

import { at, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser, type Api } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

const LONG_PAYEE = 'Swimming club Delfin Warszawa - Ursynow branch, pool entrance from the car park';
const TAGS = ['household', 'work', 'reimbursable-for-the-company-trip-to-lisbon', 'kids', 'shared'];

/** The UTC day `days` from today, as `YYYY-MM-DD`. */
function daysFromToday(days: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days))
    .toISOString()
    .slice(0, 10);
}

/**
 * Gives Recurring, Budget, Goals, Credit utilization and Trackers something to show: a monthly rule of `amount` due
 * in 5 days on `accountId`, a "Food" line (Food & drinks) with `amount` assigned this month, a goal of `amount` with a
 * date, a credit card at `-amount` of a `limit` limit, and a tracker of Food & drinks limited to `amount`.
 */
async function seedNewWidgets(client: Api, accountId: string, food: string | undefined, amount: string, limit: string) {
  await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount,
    unit: 'month',
    interval: 1,
    startDate: daysFromToday(5),
  });
  const { month } = await client.get<{ month: string }>('/api/budget');
  const line = await client.send('POST', '/api/budget/lines', { name: 'Food', categoryIds: [food] });
  await client.send('PUT', `/api/budget/lines/${line.id}/assignments/${month}`, { amount });
  const goal = await client.send('POST', '/api/goals', {
    name: 'Bike',
    currencyCode: 'USD',
    targetAmount: amount,
    targetDate: daysFromToday(200),
  });
  await client.send('PUT', `/api/goals/${goal.id}/accounts`, { accounts: [{ accountId, sharePercent: '10' }] });
  await client.send('POST', '/api/accounts', {
    name: 'Card',
    category: 'credit-card',
    currencyCode: 'USD',
    initialBalance: `-${amount}`,
    creditLimit: limit,
  });
  await client.send('POST', '/api/trackers', {
    name: 'Eating out',
    autoAdd: true,
    categoryIds: [food],
    limit: { amount, currencyCode: 'USD' },
  });
}

/**
 * USD as the base currency and a Wallet of 1,000. Today: a 300 income, a 40 Food & drinks expense at "Lidl" tagged
 * "household" and "work", and a 12 expense at a payee of 80 characters with five tags, one of them 42 characters long.
 * Yesterday: a 5 expense tagged "kids" with no payee. Recurring, Budget, Goals and Credit utilization get 100 each
 * (`seedNewWidgets`), the card's limit 1,000.
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '1000');
    const food = (await categoryIds(client))['Food & drinks'];
    const tag: Record<string, string> = {};
    for (const name of TAGS) tag[name] = (await client.send('POST', '/api/tags', { name })).id;
    const label = async (id: string, payee: string | null, tags: string[]) => {
      if (payee) {
        const { id: payeeId } = await client.send('POST', '/api/payees', { name: payee });
        await client.send('PUT', `/api/transactions/${id}/payee`, { payeeId });
      }
      await client.send('PUT', `/api/transactions/${id}/tags`, { tagIds: tags.map((name) => tag[name]) });
    };
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    await label(await createTransaction(client, { accountId, amount: '5', day: yesterday }), null, ['kids']);
    await createTransaction(client, { accountId, amount: '300', type: 'income' });
    await label(await createTransaction(client, { accountId, amount: '40', categoryId: food }), 'Lidl', [
      'household',
      'work',
    ]);
    await label(await createTransaction(client, { accountId, amount: '12', categoryId: food }), LONG_PAYEE, TAGS);
    await seedNewWidgets(client, accountId, food, '100', '1000');
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

type Box = { x: number; y: number; width: number; height: number };
type Id =
  | 'net-worth'
  | 'latest-transactions'
  | 'cash-flow'
  | 'expenses-structure'
  | 'categories-watchlist'
  | 'recurring'
  | 'budget'
  | 'goals'
  | 'credit-utilization'
  | 'fire'
  | 'balance-trend'
  | 'trackers'
  | 'assets-liabilities';

const IDS: Id[] = [
  'net-worth',
  'latest-transactions',
  'cash-flow',
  'expenses-structure',
  'categories-watchlist',
  'recurring',
  'budget',
  'goals',
  'credit-utilization',
  'fire',
  'balance-trend',
  'trackers',
  'assets-liabilities',
];

/** Each widget's box, rounded to whole pixels, in the order the widgets come in the page. */
async function widgets(page: Page): Promise<[Id, Box][]> {
  return page.locator('[data-widget]').evaluateAll((cards) =>
    cards.map((card) => {
      const rect = card.getBoundingClientRect();
      const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      return [
        (card as HTMLElement).dataset.widget as Id,
        Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Math.round(value)])) as Box,
      ];
    }),
  );
}

/** The widgets grouped by row (the same top edge), each row in order from left to right. */
function rows(boxes: [Id, Box][]): Id[][] {
  const byTop = new Map<number, [Id, Box][]>();
  for (const entry of boxes) byTop.set(entry[1].y, [...(byTop.get(entry[1].y) ?? []), entry]);
  return [...byTop.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => row.sort(([, a], [, b]) => a.x - b.x).map(([id]) => id));
}

/**
 * Opens the dashboard at `width` (with `?months=12` when `months` is 12) and checks the widgets' rows by top edge, and
 * how wide each widget is in grid columns: a card of `n` columns is `n` column widths plus the `n - 1` gaps between.
 * Returns the widgets' boxes and the grid's left and right edges.
 */
async function expectLayout(
  page: Page,
  width: number,
  expected: Id[][],
  spans: Record<Id, number>,
  columns: number,
  months: 6 | 12 = 6,
) {
  await page.setViewportSize({ width, height: 900 });
  await gotoHydrated(page, months === 12 ? '/dashboard?months=12' : '/dashboard');
  await expect(page.locator('[data-widget]')).toHaveCount(13);
  const boxes = await widgets(page);
  expect(rows(boxes), `rows at ${width}px`).toEqual(expected);

  const box = Object.fromEntries(boxes) as Record<Id, Box>;
  const grid = await page
    .locator('[data-widget]')
    .first()
    .evaluate((card) => {
      const element = card.parentElement!.parentElement!;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        width: rect.width,
        gap: parseFloat(getComputedStyle(element).columnGap),
      };
    });
  const column = (grid.width - grid.gap * (columns - 1)) / columns;
  for (const [id, span] of Object.entries(spans) as [Id, number][]) {
    expect(Math.abs(box[id].width - (column * span + grid.gap * (span - 1))), `${id} at ${width}px`).toBeLessThan(2);
  }
  return { box, grid };
}

/**
 * How far below its content each card reaches: from the bottom of the last thing in its body to the body's bottom edge,
 * less the body's padding. A card that keeps its own height has 0; a card stretched by its row has the extra space.
 */
async function slack(page: Page): Promise<Record<Id, number>> {
  const entries = await page.locator('[data-widget]').evaluateAll((cards) =>
    cards.map((card) => {
      const body = card.querySelector<HTMLElement>('[data-slot="card-content"]')!;
      const last = body.lastElementChild!.getBoundingClientRect().bottom;
      const end = body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBottom);
      return [(card as HTMLElement).dataset.widget, end - last] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<Id, number>;
}

/** The cards in `ids` are no taller than their content (to 1px). */
async function expectOwnHeight(page: Page, ids: Id[], label: string) {
  const extra = await slack(page);
  for (const id of ids) expect(extra[id], `${label}: ${id} keeps its own height`).toBeLessThanOrEqual(1);
}

/** The page and `#main` never scroll sideways. */
async function expectNoSidewaysScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.getElementById('main')!].map((root) => root.scrollWidth - root.clientWidth),
  );
  expect(overflow, `sideways scroll at ${label}`).toEqual([0, 0]);
}

for (const width of [320, 375]) {
  test(`at ${width}px the thirteen widgets stack in one column and the page never scrolls sideways`, async ({
    page,
  }) => {
    await expectLayout(
      page,
      width,
      IDS.map((id) => [id]),
      Object.fromEntries(IDS.map((id) => [id, 1])) as Record<Id, number>,
      1,
    );
    await expectNoSidewaysScroll(page, `${width}px`);
    // Net worth's month ends are a two-line list on a phone, and no month name wraps.
    const months = await page
      .getByRole('table', { name: 'Net worth at month end' })
      .getByRole('rowheader')
      .evaluateAll((headers) =>
        headers.map((header) => {
          const range = document.createRange();
          range.selectNodeContents(header);
          return [header.textContent, new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size];
        }),
      );
    expect(months.length, `Net worth months at ${width}px`).toBe(6);
    for (const [month, lines] of months) expect(lines, `${month} on one line at ${width}px`).toBe(1);
  });
}

/**
 * From 2 columns Cash flow, the tallest widget, takes the last column and two rows; the others fill the columns beside
 * it. Expenses structure is under the first row at the grid's left edge, and keeps its own height beside a 12-month
 * Cash flow, which reaches below it. Widgets in the first row are as tall as each other. Checks 12 months, then 6, and
 * returns the 6-month layout, the page left on it.
 */
async function expectCashFlowBeside(page: Page, width: number, firstRow: Id[]) {
  let six: Awaited<ReturnType<typeof expectLayout>> | undefined;
  for (const months of [12, 6] as const) {
    const layout = await expectLayout(page, width, ...layoutAt[width]!, months);
    const { box, grid } = layout;
    const label = `${width}px, ${months} months`;
    const cashFlow = box['cash-flow'];
    const expenses = box['expenses-structure'];
    expect(Math.abs(cashFlow.x + cashFlow.width - grid.right), `${label}: Cash flow in the last column`).toBeLessThan(
      2,
    );
    expect(Math.abs(expenses.x - grid.left), `${label}: Expenses structure at the left`).toBeLessThan(2);
    expect(cashFlow.y + cashFlow.height, `${label}: Cash flow beside Expenses structure`).toBeGreaterThan(expenses.y);
    if (months === 12) {
      expect(cashFlow.y + cashFlow.height, `${label}: Expenses structure keeps its height`).toBeGreaterThan(
        expenses.y + expenses.height + 40,
      );
    }
    const heights = firstRow.map((id) => box[id].height);
    expect(Math.max(...heights) - Math.min(...heights), `${label}: first row's cards equally tall`).toBeLessThanOrEqual(
      1,
    );
    if (months === 12 && width >= 2560) await expectOwnHeight(page, ['recurring'], label);
    six = layout;
  }
  return six!;
}

/** The rows (by top edge, Cash flow's two rows counted at its top), the spans and the column count per width. */
const layoutAt: Record<number, [Id[][], Record<Id, number>, number]> = {
  1280: [
    [
      ['net-worth'],
      ['latest-transactions', 'cash-flow'],
      ['expenses-structure'],
      ['categories-watchlist'],
      ['recurring', 'budget'],
      ['goals'],
      ['credit-utilization'],
      ['fire'],
      ['balance-trend'],
      ['trackers'],
      ['assets-liabilities'],
    ],
    {
      'net-worth': 2,
      'latest-transactions': 1,
      'cash-flow': 1,
      'expenses-structure': 1,
      'categories-watchlist': 2,
      recurring: 1,
      budget: 1,
      goals: 2,
      'credit-utilization': 2,
      fire: 2,
      'balance-trend': 2,
      trackers: 2,
      'assets-liabilities': 2,
    },
    2,
  ],
  1920: [
    [
      ['net-worth', 'latest-transactions', 'cash-flow'],
      ['expenses-structure'],
      ['categories-watchlist'],
      ['recurring', 'budget'],
      ['goals', 'credit-utilization'],
      ['fire'],
      ['balance-trend'],
      ['trackers'],
      ['assets-liabilities'],
    ],
    {
      'net-worth': 1,
      'latest-transactions': 1,
      'cash-flow': 1,
      'expenses-structure': 2,
      'categories-watchlist': 3,
      recurring: 1,
      budget: 2,
      goals: 2,
      'credit-utilization': 1,
      fire: 3,
      'balance-trend': 3,
      trackers: 3,
      'assets-liabilities': 3,
    },
    3,
  ],
  2560: [
    [
      ['net-worth', 'latest-transactions', 'cash-flow'],
      ['expenses-structure', 'recurring'],
      ['categories-watchlist', 'budget'],
      ['goals', 'credit-utilization'],
      ['fire'],
      ['balance-trend'],
      ['trackers'],
      ['assets-liabilities'],
    ],
    {
      'net-worth': 2,
      'latest-transactions': 1,
      'cash-flow': 1,
      'expenses-structure': 2,
      'categories-watchlist': 2,
      recurring: 1,
      budget: 2,
      goals: 2,
      'credit-utilization': 2,
      fire: 4,
      'balance-trend': 4,
      trackers: 4,
      'assets-liabilities': 4,
    },
    4,
  ],
};

/** Recurring and Budget share a row in the middle of the grid, so it stretches them and they end together. */
function expectEndTogether(box: Record<Id, Box>, label: string) {
  const end = (id: Id) => box[id].y + box[id].height;
  expect(Math.abs(end('recurring') - end('budget')), `${label}: Recurring and Budget end together`).toBeLessThanOrEqual(
    1,
  );
}

test('at 1280px the grid has two columns, Cash flow beside Latest transactions and Expenses structure', async ({
  page,
}) => {
  const { box } = await expectCashFlowBeside(page, 1280, ['net-worth']);
  expect(box['expenses-structure'].x, 'Expenses structure under Latest transactions').toBe(
    box['latest-transactions'].x,
  );
  expectEndTogether(box, '1280px');
  // Goals and Credit utilization each span both columns, one under the other.
  expect(box['credit-utilization'].y, 'Credit utilization under Goals').toBeGreaterThan(box.goals.y);
  // Cash flow's months are two-line statements here; their In amounts end in one column.
  const ins = await page
    .getByRole('table', { name: 'Income and expenses by month' })
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) => row.querySelector('td [data-slot="money"]')!.getBoundingClientRect().right),
    );
  expect(ins.length).toBeGreaterThan(1);
  expect(Math.max(...ins) - Math.min(...ins), 'In amounts end together').toBeLessThanOrEqual(1);
});

test('at 1920px the grid has three columns, Expenses structure across two beside Cash flow', async ({ page }) => {
  const { box } = await expectCashFlowBeside(page, 1920, ['net-worth', 'latest-transactions']);
  expectEndTogether(box, '1920px');
  await expectOwnHeight(
    page,
    ['goals', 'credit-utilization', 'balance-trend', 'trackers', 'assets-liabilities'],
    '1920px',
  );
});

test('at 2560px the grid has four columns and Expenses structure spans two, its ring beside its table', async ({
  page,
}) => {
  const { box, grid } = await expectCashFlowBeside(page, 2560, ['net-worth', 'latest-transactions']);
  // Recurring is in the third column of the second row, beside Cash flow.
  const column = (grid.width - grid.gap * 3) / 4;
  expect(Math.abs(box.recurring.x - (grid.left + 2 * (column + grid.gap))), 'Recurring in column 3').toBeLessThan(2);
  expect(box.recurring.y, 'Recurring in row 2').toBe(box['expenses-structure'].y);
  await expectOwnHeight(page, ['recurring', 'budget', 'goals', 'credit-utilization', 'balance-trend'], '2560px');
  const expenses = page.locator('[data-widget="expenses-structure"]');
  const ring = await expenses.locator('[data-slot="chart"]').boundingBox();
  const table = await expenses.getByRole('table', { name: 'Spending by category' }).boundingBox();
  expect(ring!.x + ring!.width, 'ring beside the table').toBeLessThan(table!.x);
  expect(ring!.y + ring!.height, 'ring beside the table').toBeGreaterThan(table!.y);
});

test('every Latest transactions title stays readable beside its tags, from 320px to 2560px', async ({ page }) => {
  for (const width of [320, 375, 768, 1280, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoHydrated(page, '/dashboard');
    const latest = page.locator('[data-widget="latest-transactions"]');
    await expect(latest.locator('tbody tr')).toHaveCount(4);
    const lines = await latest.locator('tbody tr').evaluateAll((rows) =>
      rows.map((row) => {
        const title = row.querySelector<HTMLElement>('[title].truncate.font-medium')!;
        const line = title.closest<HTMLElement>('[class*="@container/line"]')!;
        const tags = [...row.querySelectorAll<HTMLElement>('[data-tags]')].filter(
          (set) => getComputedStyle(set).display !== 'none',
        );
        const { width: shown, height } = title.getBoundingClientRect();
        return {
          text: title.textContent!,
          shown,
          height,
          full: title.scrollWidth,
          // How far the shown tags reach past the line's right edge.
          past: Math.max(
            0,
            ...tags.map((set) => set.getBoundingClientRect().right - line.getBoundingClientRect().right),
          ),
          sets: tags.length,
          tagged: row.querySelector('[data-tags]') !== null,
        };
      }),
    );
    for (const line of lines) {
      const label = `"${line.text.slice(0, 20)}" at ${width}px`;
      expect(line.height, `${label}: title shown`).toBeGreaterThan(0);
      // The whole title, or at least 5rem of it: about ten characters before the "…".
      expect(line.shown, `${label}: title width`).toBeGreaterThanOrEqual(Math.min(line.full, 80) - 0.5);
      expect(line.past, `${label}: tags inside the line`).toBeLessThanOrEqual(0.5);
      expect(line.sets, `${label}: one set of tag badges`).toBe(line.tagged ? 1 : 0);
    }
    // Beside the 8.5rem amount column a cut title at 1280px is about 160px.
    if (width === 1280)
      expect(Math.max(...lines.map((line) => line.shown)), 'longest title at 1280px').toBeGreaterThan(150);
    const table = await latest
      .locator('[data-slot="table-container"]')
      .evaluate((container) => container.scrollWidth - container.clientWidth);
    expect(table, `Latest transactions scrolls sideways at ${width}px`).toBe(0);
    await expectNoSidewaysScroll(page, `${width}px`);
  }
});

test.describe('with 11- and 12-digit amounts', () => {
  let large: Cookie[] = [];

  /**
   * This month: a 987,654,321,098.76 income, a 98,765,432,109.87 expense and a transfer of 987,654,321,098.76, so the
   * net result is +USD 888,888,888,988.89. Last month: a 987,654,321,098.76 expense, so Cash flow has its badge.
   * Recurring, Budget, Goals and Credit utilization get 987,654,321,098.76 each, the card's limit 98,765,432,109.87.
   */
  test.beforeAll(async ({ browser }) => {
    ({ cookies: large } = await sharedUser(browser, async (client) => {
      await setBaseCurrency(client);
      // The Wallet's opening balance offsets the card's, so Net worth stays within 12 digits.
      const wallet = await createAccount(client, 'Wallet', '987654321098.76');
      const savings = await createAccount(client, 'Savings', '0');
      const food = (await categoryIds(client))['Food & drinks'];
      const now = new Date();
      const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
      await createTransaction(client, { accountId: wallet, amount: '987654321098.76', type: 'income' });
      await createTransaction(client, { accountId: wallet, amount: '98765432109.87', categoryId: food });
      await createTransaction(client, { accountId: wallet, amount: '987654321098.76', day: lastMonth });
      await client.send('POST', '/api/transfers', {
        fromAccountId: wallet,
        toAccountId: savings,
        fromAmount: '987654321098.76',
        toAmount: '987654321098.76',
        time: at(),
        note: null,
      });
      await seedNewWidgets(client, wallet, food, '987654321098.76', '98765432109.87');
    }));
  });

  test.beforeEach(async ({ context }) => {
    await context.addCookies(large);
  });

  for (const widths of [
    [320, 375],
    [1280, 1920, 2560],
  ]) {
    test(`every amount stays inside its box and nothing scrolls sideways at ${widths.join(', ')}px`, async ({
      page,
    }) => {
      for (const width of widths) {
        await page.setViewportSize({ width, height: 900 });
        await gotoHydrated(page, '/dashboard');
        await expect(page.getByRole('region', { name: 'Cash flow', exact: true })).toContainText('vs previous month');
        // Each line of an amount (a wrapped one has two) against the box its `fit` is measured on, its parent. Latest
        // transactions shares the Transactions page's box and its bound, 11 digits for a single transaction, so its
        // 12-digit amounts are left out there (DESIGN.md, Money). Amounts only screen readers get (Recurring's list of
        // days) have no box on screen.
        const outside = await page.locator('[data-widget] [data-slot="money"]').evaluateAll((amounts) =>
          amounts.flatMap((amount) => {
            if (amount.closest('.sr-only')) return [];
            const digits = (amount.textContent!.split('.')[0]!.match(/\d/g) ?? []).length;
            if (amount.closest('[data-widget="latest-transactions"]') && digits > 11) return [];
            const box = amount.parentElement!.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(amount);
            return [...range.getClientRects()]
              .filter((line) => line.left < box.left - 0.5 || line.right > box.right + 0.5)
              .map((line) => `${amount.textContent} (${Math.round(line.width)}px in ${Math.round(box.width)}px)`);
          }),
        );
        expect(outside, `amounts outside their box at ${width}px`).toEqual([]);
        await expectNoSidewaysScroll(page, `${width}px with 12-digit amounts`);
      }
    });
  }
});

test.describe('change badges', () => {
  let small: Cookie[] = [];
  let huge: Cookie[] = [];

  /** A Wallet of 0 with `before` of income on the 1st of last month and `now` of income today. */
  const grew = (before: string, now: string) => async (client: Api) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '0');
    const today = new Date();
    const lastMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
    await createTransaction(client, { accountId, amount: before, type: 'income', day: lastMonth });
    await createTransaction(client, { accountId, amount: now, type: 'income' });
  };

  /**
   * Small: 100 last month and 50 more this month, so Net worth rises 50% and Cash flow falls 50%. Huge: 0.01 last month
   * and 987,654,321,098.76 this month, so both badges read about +9,876,543,210,987,600%.
   */
  test.beforeAll(async ({ browser }) => {
    ({ cookies: small } = await sharedUser(browser, grew('100', '50')));
    ({ cookies: huge } = await sharedUser(browser, grew('0.01', '987654321098.76')));
  });

  type Rect = { top: number; bottom: number; left: number; right: number; width: number };
  type Placement = { card: Rect; figure: Rect; badge: Rect; caption: Rect };

  /**
   * The card, the change figure's box (the parent `fit` measures), the badge, and the caption the badge goes with:
   * Net worth's "Change in …", Cash flow's "vs previous month".
   */
  async function placement(page: Page, id: 'net-worth' | 'cash-flow'): Promise<Placement> {
    const card = page.locator(`[data-widget="${id}"]`);
    // Net worth's change is in its "Change in …" group; Cash flow's is its headline, the widget's first amount.
    const scope = id === 'net-worth' ? card.getByRole('group', { name: /^Change in / }) : card;
    const rect = (element: Element) => {
      const { top, bottom, left, right, width } = element.getBoundingClientRect();
      return { top, bottom, left, right, width };
    };
    return {
      card: await card.evaluate(rect),
      figure: await scope
        .locator('[data-slot="money"]')
        .first()
        .evaluate((money) => {
          const { top, bottom, left, right, width } = money.parentElement!.getBoundingClientRect();
          return { top, bottom, left, right, width };
        }),
      badge: await scope.locator('[data-slot="badge"]').first().evaluate(rect),
      caption: await (id === 'net-worth' ? scope.locator('#net-worth-change') : card.getByText('vs previous month'))
        .first()
        .evaluate(rect),
    };
  }

  const overlap = (a: Rect, b: Rect) => a.top < b.bottom && a.bottom > b.top;
  /** Net worth: the badge on its caption's line, right after it, or wrapped under it; either way above the figure. */
  const byCaption = ({ caption, badge, figure }: Placement) =>
    badge.bottom <= figure.top + 0.5 &&
    ((overlap(badge, caption) && badge.left >= caption.right - 0.5 && badge.left - caption.right <= 12) ||
      (badge.top >= caption.bottom - 0.5 && Math.abs(badge.left - caption.left) <= 0.5));
  /** Cash flow: the badge beside its figure, or on a line of its own below it. */
  const wrapped = ({ figure, badge }: Placement) => badge.top >= figure.bottom - 0.5;
  const beside = ({ figure, badge }: Placement) => badge.left >= figure.right - 0.5 && overlap(badge, figure);

  /** The badge never covers its figure and stays inside its card; the figure keeps the room for 12 digits. */
  function expectClear(p: Placement, id: 'net-worth' | 'cash-flow', label: string) {
    if (id === 'net-worth') expect(byCaption(p), `${label}: badge by its caption`).toBe(true);
    else expect(wrapped(p) || beside(p), `${label}: badge beside or below its figure`).toBe(true);
    expect(p.badge.left, `${label}: badge inside the card`).toBeGreaterThanOrEqual(p.card.left - 0.5);
    expect(p.badge.right, `${label}: badge inside the card`).toBeLessThanOrEqual(p.card.right + 0.5);
    expect(p.figure.width, `${label}: room for 12 digits`).toBeGreaterThanOrEqual(176);
  }

  test('a small badge sits by its caption on Net worth and beside its figure on Cash flow from 1280px', async ({
    context,
    page,
  }) => {
    await context.addCookies(small);
    for (const width of [1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      for (const id of ['net-worth', 'cash-flow'] as const) {
        const p = await placement(page, id);
        expectClear(p, id, `${id} at ${width}px`);
        if (id === 'net-worth') {
          expect(overlap(p.badge, p.caption), `net-worth at ${width}px: badge on the caption's line`).toBe(true);
        } else expect(beside(p), `cash-flow at ${width}px: badge beside its figure`).toBe(true);
      }
    }
  });

  test('a badge too wide for its line wraps: under the caption on Net worth, under the figure on Cash flow', async ({
    context,
    page,
  }) => {
    await context.addCookies(huge);
    for (const width of [320, 375, 1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      await expect(page.locator('[data-widget="cash-flow"] [data-slot="badge"]')).toContainText('%');
      for (const id of ['net-worth', 'cash-flow'] as const) {
        const p = await placement(page, id);
        expectClear(p, id, `${id} at ${width}px`);
        if (width <= 375) {
          const below = id === 'net-worth' ? p.badge.top >= p.caption.bottom - 0.5 : wrapped(p);
          expect(below, `${id} at ${width}px: badge on a line of its own`).toBe(true);
        }
      }
    }
  });

  test('hiding amounts moves neither a badge nor its figure', async ({ context, page }) => {
    await context.addCookies(huge);
    for (const width of [375, 1280, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      const main = page.locator('#main');
      // On a phone the switch is in the sidebar's sheet, which closes again before the boxes are read.
      const toggle = async (name: 'Hide amounts' | 'Show amounts') => {
        const phone = width < 768;
        if (phone) await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
        await page.getByRole('navigation', { name: 'User' }).getByRole('button', { name }).click();
        if (phone) {
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog', { name: 'Sidebar' })).toBeHidden();
        }
        await (name === 'Hide amounts' ? expect(main) : expect(main).not).toContainText('••••');
      };
      const shown = [await placement(page, 'net-worth'), await placement(page, 'cash-flow')];
      await toggle('Hide amounts');
      const hidden = [await placement(page, 'net-worth'), await placement(page, 'cash-flow')];
      expect(hidden, `badges and figures at ${width}px`).toEqual(shown);
      await expect(page.locator('[data-widget="net-worth"] [data-slot="badge"]')).toContainText('%');
      await toggle('Show amounts');
    }
  });
});
