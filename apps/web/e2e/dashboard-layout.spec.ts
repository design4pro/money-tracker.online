import { expect, test, type Cookie, type Page } from '@playwright/test';

import { at, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated } from './helpers';

// The tests only read the data, so one user per worker, seeded through the API, serves them all.
let auth: Cookie[] = [];

/** USD as the base currency, a Wallet of 1,000, and today a 40 Food & drinks expense and a 300 income. */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '1000');
    const food = (await categoryIds(client))['Food & drinks'];
    await createTransaction(client, { accountId, amount: '40', categoryId: food });
    await createTransaction(client, { accountId, amount: '300', type: 'income' });
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

type Box = { x: number; y: number; width: number; height: number };
type Id = 'net-worth' | 'latest-transactions' | 'cash-flow' | 'expenses-structure';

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
 * Opens the dashboard at `width` and checks the widgets' rows, that the cards of a row are equally tall (±1px), and
 * how wide each widget is in grid columns: a card of `n` columns is `n` column widths plus the `n - 1` gaps between.
 */
async function expectLayout(page: Page, width: number, expected: Id[][], spans: Record<Id, number>, columns: number) {
  await page.setViewportSize({ width, height: 900 });
  await gotoHydrated(page, '/dashboard');
  await expect(page.locator('[data-widget]')).toHaveCount(4);
  const boxes = await widgets(page);
  expect(rows(boxes), `rows at ${width}px`).toEqual(expected);

  const box = Object.fromEntries(boxes) as Record<Id, Box>;
  for (const row of expected) {
    const heights = row.map((id) => box[id].height);
    expect(Math.max(...heights) - Math.min(...heights), `card heights in a row at ${width}px`).toBeLessThanOrEqual(1);
  }

  const grid = await page
    .locator('[data-widget]')
    .first()
    .evaluate((card) => {
      const element = card.parentElement!.parentElement!;
      const style = getComputedStyle(element);
      return { width: element.getBoundingClientRect().width, gap: parseFloat(style.columnGap) };
    });
  const column = (grid.width - grid.gap * (columns - 1)) / columns;
  for (const [id, span] of Object.entries(spans) as [Id, number][]) {
    expect(Math.abs(box[id].width - (column * span + grid.gap * (span - 1))), `${id} at ${width}px`).toBeLessThan(2);
  }
}

test('on a phone the widgets stack in one column and the page never scrolls sideways', async ({ page }) => {
  await expectLayout(
    page,
    375,
    [['net-worth'], ['latest-transactions'], ['cash-flow'], ['expenses-structure']],
    { 'net-worth': 1, 'latest-transactions': 1, 'cash-flow': 1, 'expenses-structure': 1 },
    1,
  );
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.getElementById('main')!].map((root) => root.scrollWidth - root.clientWidth),
  );
  expect(overflow).toEqual([0, 0]);
});

test('at 1280px the grid has two columns', async ({ page }) => {
  await expectLayout(
    page,
    1280,
    [['net-worth'], ['latest-transactions', 'cash-flow'], ['expenses-structure']],
    { 'net-worth': 2, 'latest-transactions': 1, 'cash-flow': 1, 'expenses-structure': 2 },
    2,
  );
});

test('at 1920px the grid has three columns', async ({ page }) => {
  await expectLayout(
    page,
    1920,
    [
      ['net-worth', 'latest-transactions'],
      ['cash-flow', 'expenses-structure'],
    ],
    { 'net-worth': 2, 'latest-transactions': 1, 'cash-flow': 1, 'expenses-structure': 2 },
    3,
  );
});

test('at 2560px the grid has four columns and the ring sits beside its table', async ({ page }) => {
  await expectLayout(
    page,
    2560,
    [['net-worth', 'latest-transactions', 'cash-flow'], ['expenses-structure']],
    { 'net-worth': 2, 'latest-transactions': 1, 'cash-flow': 1, 'expenses-structure': 4 },
    4,
  );
  const expenses = page.locator('[data-widget="expenses-structure"]');
  const ring = await expenses.locator('[data-slot="chart"]').boundingBox();
  const table = await expenses.getByRole('table', { name: 'Spending by category' }).boundingBox();
  expect(ring!.x + ring!.width, 'ring beside the table').toBeLessThan(table!.x);
  expect(ring!.y + ring!.height, 'ring beside the table').toBeGreaterThan(table!.y);
});

test.describe('with 11- and 12-digit amounts', () => {
  let large: Cookie[] = [];

  /**
   * This month: a 987,654,321,098.76 income, a 98,765,432,109.87 expense and a transfer of 987,654,321,098.76, so the
   * net result is +USD 888,888,888,988.89. Last month: a 987,654,321,098.76 expense, so Cash flow has its badge.
   */
  test.beforeAll(async ({ browser }) => {
    ({ cookies: large } = await sharedUser(browser, async (client) => {
      await setBaseCurrency(client);
      const wallet = await createAccount(client, 'Wallet', '0');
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
    }));
  });

  test.beforeEach(async ({ context }) => {
    await context.addCookies(large);
  });

  test('every amount stays inside its box from 320px to 2560px', async ({ page }) => {
    for (const width of [320, 375, 1280, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      await expect(page.getByRole('region', { name: 'Cash flow', exact: true })).toContainText('vs previous month');
      // Each line of an amount (a wrapped one has two) against the box its `fit` is measured on, its parent.
      const outside = await page.locator('[data-widget] [data-slot="money"]').evaluateAll((amounts) =>
        amounts.flatMap((amount) => {
          const box = amount.parentElement!.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(amount);
          return [...range.getClientRects()]
            .filter((line) => line.left < box.left - 0.5 || line.right > box.right + 0.5)
            .map((line) => `${amount.textContent} (${Math.round(line.width)}px in ${Math.round(box.width)}px)`);
        }),
      );
      expect(outside, `amounts outside their box at ${width}px`).toEqual([]);
    }
  });
});
