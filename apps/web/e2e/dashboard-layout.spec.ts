import { expect, test, type Cookie, type Page } from '@playwright/test';

import { at, categoryIds, createAccount, createTransaction, setBaseCurrency, sharedUser, type Api } from './api';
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
  type Placement = { card: Rect; figure: Rect; badge: Rect };

  /** The card, the change figure's box (the parent `fit` measures) and the badge of a widget. */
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
    };
  }

  const wrapped = ({ figure, badge }: Placement) => badge.top >= figure.bottom - 0.5;
  const beside = ({ figure, badge }: Placement) =>
    badge.left >= figure.right - 0.5 && badge.top < figure.bottom && badge.bottom > figure.top;

  /** The badge never covers its figure and stays inside its card; the figure keeps the room for 12 digits. */
  function expectClear(p: Placement, label: string) {
    expect(wrapped(p) || beside(p), `${label}: badge beside or below its figure`).toBe(true);
    expect(p.badge.left, `${label}: badge inside the card`).toBeGreaterThanOrEqual(p.card.left - 0.5);
    expect(p.badge.right, `${label}: badge inside the card`).toBeLessThanOrEqual(p.card.right + 0.5);
    expect(p.figure.width, `${label}: room for 12 digits`).toBeGreaterThanOrEqual(176);
  }

  test('a small badge sits beside its figure from 1280px', async ({ context, page }) => {
    await context.addCookies(small);
    for (const width of [1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      for (const id of ['net-worth', 'cash-flow'] as const) {
        const p = await placement(page, id);
        expectClear(p, `${id} at ${width}px`);
        expect(beside(p), `${id} at ${width}px: badge beside its figure`).toBe(true);
      }
    }
  });

  test('a badge too wide to sit beside its figure wraps below it, at the right on Net worth', async ({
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
        expectClear(p, `${id} at ${width}px`);
        if (width <= 375) expect(wrapped(p), `${id} at ${width}px: badge below its figure`).toBe(true);
        if (id === 'net-worth' && wrapped(p)) {
          expect(
            Math.abs(p.badge.right - p.figure.right),
            `net-worth at ${width}px: wrapped badge at the right`,
          ).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('hiding amounts moves neither a badge nor its figure', async ({ context, page }) => {
    await context.addCookies(huge);
    for (const width of [1280, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoHydrated(page, '/dashboard');
      const main = page.locator('#main');
      const shown = [await placement(page, 'net-worth'), await placement(page, 'cash-flow')];
      await page.getByRole('button', { name: 'Hide amounts' }).click();
      await expect(main).toContainText('••••');
      const hidden = [await placement(page, 'net-worth'), await placement(page, 'cash-flow')];
      expect(hidden, `badges and figures at ${width}px`).toEqual(shown);
      await expect(page.locator('[data-widget="net-worth"] [data-slot="badge"]')).toContainText('%');
      await page.getByRole('button', { name: 'Show amounts' }).click();
      await expect(main).not.toContainText('••••');
    }
  });
});
