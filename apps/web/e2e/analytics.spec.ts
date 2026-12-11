import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';

import { createAccount, createTransaction, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated, watchHydration } from './helpers';

const now = new Date();
const year = now.getUTCFullYear();
const month = now.getUTCMonth();
const today = now.toISOString().slice(0, 10);
const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const monthName = (y: number, m: number) =>
  new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The query string of the `count` whole months ending with this one. */
const lastMonths = (count: number) => ({ from: day(year, month - count + 1, 1), to: day(year, month + 1, 0) });

// The tests only read the data, so one user per worker serves them all.
let auth: Cookie[] = [];

/** USD and a Wallet: 500 in and 40 out today, and 70 out on 15 June last year, the first day with figures. */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '1000');
    await createTransaction(client, { accountId, amount: '500', type: 'income' });
    await createTransaction(client, { accountId, amount: '40' });
    await createTransaction(client, { accountId, amount: '70', day: day(year - 1, 5, 15) });
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

const table = (page: Page, period = 'month') => page.getByRole('table', { name: `Income and expenses by ${period}` });
/** Every row of the table but the header. */
const periods = (page: Page, period?: string) =>
  table(page, period)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader') });
const row = (page: Page, name: string, period?: string): Locator =>
  periods(page, period).filter({ has: page.getByRole('rowheader', { name, exact: true }) });
const grouping = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });

async function expectRange(page: Page, range: { from: string; to: string }, granularity = 'month') {
  await expect(page).toHaveURL((url) => {
    const params = url.searchParams;
    return (
      params.get('from') === range.from && params.get('to') === range.to && params.get('granularity') === granularity
    );
  });
}

async function choosePreset(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'Range preset' }).click();
  await page.getByRole('option', { name, exact: true }).click();
}

test('without params it shows the last 12 whole months, monthly, rendered on the server', async ({ page }) => {
  const hydration = watchHydration(page);
  await gotoHydrated(page, '/analytics');

  await expect(page.getByRole('tab', { name: 'Cash flow' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Cash flow' })).toHaveAttribute('href', /^\/analytics/);
  await expect(page.getByRole('combobox', { name: 'Range preset' })).toHaveText('Last 12 months');
  await expect(grouping(page, 'Month')).toBeChecked();
  await expect(periods(page)).toHaveCount(12);
  await expect(row(page, monthName(year, month))).toContainText('USD 500.00');
  await expect(row(page, monthName(year, month))).toContainText('USD 40.00');
  await expect(page.getByRole('img', { name: 'Income and expenses by month chart' })).toBeVisible();
  expect(hydration).toEqual([]);
});

test('an old ?month link opens the 12 months ending at that month', async ({ page }) => {
  await gotoHydrated(page, `/analytics?month=${year - 1}-06`);

  await expect(periods(page)).toHaveCount(12);
  // Newest first.
  await expect(periods(page).first().getByRole('rowheader')).toHaveText(monthName(year - 1, 5));
  await expect(periods(page).last().getByRole('rowheader')).toHaveText(monthName(year - 2, 6));
  await expect(row(page, monthName(year - 1, 5))).toContainText('USD 70.00');
});

test('every preset updates the URL and the figures, and a reload keeps them', async ({ page }) => {
  await gotoHydrated(page, '/analytics');

  const presets = [
    { name: 'This month', range: lastMonths(1), rows: 1 },
    { name: 'Last 3 months', range: lastMonths(3), rows: 3 },
    { name: 'Last 6 months', range: lastMonths(6), rows: 6 },
    { name: 'This year', range: { from: day(year, 0, 1), to: today }, rows: month + 1 },
    { name: 'Previous year', range: { from: day(year - 1, 0, 1), to: day(year - 1, 11, 31) }, rows: 12 },
    // June last year to this month.
    { name: 'All time', range: { from: day(year - 1, 5, 15), to: today }, rows: 7 + month + 1 },
    { name: 'Last 12 months', range: lastMonths(12), rows: 12 },
  ];
  for (const preset of presets) {
    await choosePreset(page, preset.name);
    await expectRange(page, preset.range);
    await expect(periods(page), preset.name).toHaveCount(preset.rows);
  }

  await choosePreset(page, 'Previous year');
  await expect(row(page, monthName(year - 1, 5))).toContainText('USD 70.00');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Range preset' })).toHaveText('Previous year');
  await expect(row(page, monthName(year - 1, 5))).toContainText('USD 70.00');
});

test('every grouping updates the URL and the figures; reload and Back restore it', async ({ page }) => {
  const range = { from: day(year - 1, 0, 1), to: day(year - 1, 11, 31) };
  await gotoHydrated(page, `/analytics?from=${range.from}&to=${range.to}`);

  await grouping(page, 'Quarter').click();
  await expectRange(page, range, 'quarter');
  await expect(periods(page, 'quarter')).toHaveCount(4);
  await expect(row(page, `Q2 ${year - 1}`, 'quarter')).toContainText('USD 70.00');

  await grouping(page, 'Year').click();
  await expectRange(page, range, 'year');
  await expect(periods(page, 'year')).toHaveCount(1);
  await expect(row(page, String(year - 1), 'year')).toContainText('USD 70.00');

  await grouping(page, 'Week').click();
  await expectRange(page, range, 'week');
  await expect(periods(page, 'week').filter({ hasText: 'USD 70.00' })).toHaveCount(1);

  await grouping(page, 'Month').click();
  await expectRange(page, range, 'month');
  await expect(periods(page)).toHaveCount(12);

  await page.goBack();
  await expectRange(page, range, 'week');
  await page.reload();
  await expect(grouping(page, 'Week')).toBeChecked();
  await expect(periods(page, 'week').filter({ hasText: 'USD 70.00' })).toHaveCount(1);
});

test('a custom range picked in the calendar updates the URL and the figures, and a reload keeps it', async ({
  page,
}) => {
  const y = year - 1;
  await gotoHydrated(page, `/analytics?from=${day(y, 5, 1)}&to=${day(y, 5, 30)}`);
  await expect(page.getByRole('combobox', { name: 'Range preset' })).toHaveText('Custom range');

  await page.getByRole('button', { name: /^Custom range:/ }).click();
  const calendar = page.getByRole('dialog', { name: 'Custom range' });
  await expect(calendar.getByRole('button', { name: 'Apply' })).toBeDisabled();
  await calendar.getByRole('button', { name: new RegExp(`June 10th, ${y}`) }).click();
  await calendar.getByRole('button', { name: new RegExp(`June 20th, ${y}`) }).click();
  await calendar.getByRole('button', { name: 'Apply' }).click();

  const range = { from: day(y, 5, 10), to: day(y, 5, 20) };
  await expectRange(page, range);
  await expect(calendar).toBeHidden();
  await expect(row(page, monthName(y, 5))).toContainText('USD 70.00');
  await page.reload();
  await expect(page.getByRole('button', { name: `Custom range: 10 Jun ${y} – 20 Jun ${y}` })).toBeVisible();
  await expectRange(page, range);
});

test('a grouping with too many periods for the range is disabled, and its tooltip says why', async ({ page }) => {
  // By year, so the long range renders few rows and hydrates as fast as any other.
  await gotoHydrated(page, `/analytics?from=2000-01-01&to=${today}&granularity=year`);

  const week = grouping(page, 'Week');
  await expect(week).toHaveAttribute('aria-disabled', 'true');
  await week.hover();
  await expect(page.getByRole('tooltip')).toContainText('This range has more than 500 weeks.');
  // `force`: Playwright waits for an `aria-disabled` control to be enabled.
  await week.click({ force: true });
  await expect(grouping(page, 'Year')).toBeChecked();
  expect(new URL(page.url()).searchParams.get('granularity')).toBe('year');
});

const summary = (page: Page) => page.getByRole('region', { name: 'Summary' });
/** A summary figure: its value, then its change against the previous range. */
const figure = (page: Page, name: string) => summary(page).locator(`dt:text-is("${name}") ~ dd`);
const expenses = (page: Page) => page.getByRole('region', { name: 'Expenses structure' });

test('the summary and the Expenses structure compare the range with the previous one', async ({ page }) => {
  // July last year against June, which had the 70 expense.
  await gotoHydrated(page, `/analytics?from=${day(year - 1, 6, 1)}&to=${day(year - 1, 6, 31)}`);

  await expect(summary(page)).toContainText(`vs 1 Jun ${year - 1} – 30 Jun ${year - 1}`);
  await expect(figure(page, 'Income')).toHaveText([/USD\s0\.00/, 'no previous data']);
  await expect(figure(page, 'Expenses')).toHaveText([/USD\s0\.00/, '−100%']);
  await expect(figure(page, 'Net')).toHaveText([/USD\s0\.00/, '+100%']);
  await expect(figure(page, 'Savings rate')).toHaveText(['—no income', 'no previous data']);
  await expect(expenses(page)).toContainText('No spending in this range.');

  await choosePreset(page, 'This month');
  await expect(figure(page, 'Income')).toHaveText([/USD\s500\.00/, 'no previous data']);
  await expect(figure(page, 'Savings rate')).toHaveText(['92%', 'no previous data']);
  const table = expenses(page).getByRole('table', { name: 'Spending by category' });
  await expect(table.getByRole('row', { name: /No category/ })).toContainText(/100%.*New.*USD\s40\.00/);
  await expect(expenses(page).getByRole('img', { name: 'Spending structure chart' })).toBeVisible();
});

test("this month's figures equal the dashboard's Cash flow widget", async ({ page }) => {
  const { from, to } = lastMonths(1);
  await gotoHydrated(page, `/analytics?from=${from}&to=${to}`);
  const value = async (name: string) => (await figure(page, name).first().innerText()).trim();
  const [income, spent, net, rate] = [
    await value('Income'),
    await value('Expenses'),
    await value('Net'),
    await value('Savings rate'),
  ];

  await gotoHydrated(page, '/dashboard');
  const widget = page.getByRole('region', { name: 'Cash flow', exact: true });
  await expect(widget.locator('dt:text-is("Income") + dd')).toHaveText(income);
  await expect(widget.locator('dt:text-is("Expenses") + dd')).toHaveText(spent);
  await expect(widget.locator('dt:text-is("Saved") + dd')).toHaveText(rate);
  await expect(widget).toContainText(net);
});

const moneyFlow = (page: Page) => page.getByRole('region', { name: 'Money flow', exact: true });

test('the money flow shows where the income of the range went, as a diagram and a table', async ({ page }) => {
  const { from, to } = lastMonths(1);
  await gotoHydrated(page, `/analytics?from=${from}&to=${to}`);

  const chart = moneyFlow(page).getByRole('img', { name: 'Money flow chart' });
  await expect(chart.locator('.recharts-sankey-node')).toHaveCount(4);
  await expect(chart.locator('.recharts-sankey-link')).toHaveCount(3);
  // The total and Saved are in the income colour, the categories in the first categorical colour of their side.
  const fills = await chart
    .locator('.recharts-sankey-node')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('fill')));
  expect(fills).toEqual(['var(--chart-1)', 'var(--color-chart-income)', 'var(--chart-1)', 'var(--color-chart-income)']);

  const figures = moneyFlow(page).getByRole('table', { name: 'Money flow figures' });
  await expect(figures.getByRole('row', { name: /Uncategorized income/ })).toContainText(/100%\s*USD\s500\.00/);
  await expect(figures.getByRole('row', { name: /Total/ })).toContainText(/100%\s*USD\s500\.00/);
  await expect(figures.getByRole('row', { name: /^Uncategorized(?! income)/ })).toContainText(/8%\s*USD\s40\.00/);
  await expect(figures.getByRole('row', { name: /Saved/ })).toContainText(/92%\s*USD\s460\.00/);

  await chart.locator('.recharts-sankey-node').last().hover();
  await expect(moneyFlow(page).locator('.recharts-tooltip-wrapper')).toContainText(/Saved\s*USD\s460\.00/);
});

test('a range with no money moved shows an empty money flow instead of a blank chart', async ({ page }) => {
  await gotoHydrated(page, `/analytics?from=${day(year - 1, 6, 1)}&to=${day(year - 1, 6, 31)}`);

  await expect(moneyFlow(page)).toContainText('No money flow in this range.');
  await expect(moneyFlow(page).getByRole('img')).toHaveCount(0);
  await expect(moneyFlow(page).getByRole('table')).toHaveCount(0);
});

test('hidden amounts hide every figure, the chart tooltips included', async ({ page }) => {
  await gotoHydrated(page, '/analytics');
  await page.getByRole('button', { name: 'Hide amounts' }).click();

  const amount = /[A-Z]{3}\s\d/;
  const main = page.locator('#main');
  await expect(row(page, monthName(year, month))).toContainText('••••');
  await expect(summary(page)).toContainText('••••');
  await expect(expenses(page).getByRole('row', { name: /No category/ })).toContainText('••••');
  await expect(moneyFlow(page).getByRole('row', { name: /Saved/ })).toContainText('••••');
  await expect(main).not.toContainText(amount);

  const flowTooltip = moneyFlow(page).locator('.recharts-tooltip-wrapper');
  const expectMaskedSaved = async (named: RegExp) => {
    await expect(flowTooltip).toContainText(named);
    await expect(flowTooltip).toContainText('••••');
    await expect(flowTooltip).not.toContainText(amount);
  };
  await moneyFlow(page).locator('.recharts-sankey-node').last().hover();
  await expectMaskedSaved(/^Saved/);
  // The link into Saved. The pointer goes to the middle of its curve: a link is a stroke, so its box has no area to
  // aim `hover` at.
  const link = moneyFlow(page).locator('.recharts-sankey-link').last();
  await link.scrollIntoViewIfNeeded();
  const middle = await link.evaluate((path: SVGPathElement) => {
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!);
    return { x: point.x, y: point.y };
  });
  await page.mouse.move(middle.x, middle.y);
  await expectMaskedSaved(/^Total - Saved/);

  await page.locator('.recharts-bar-rectangle').last().hover();
  const tooltip = page.locator('.recharts-tooltip-wrapper').first();
  await expect(tooltip).toContainText('Income');
  await expect(tooltip).toContainText('••••');
  await expect(tooltip).not.toContainText(amount);
});

test('an API error shows the page error state', async ({ page }) => {
  await gotoHydrated(page, '/analytics');
  // The loader reaches the API through a server function, whose id names it; that one call answers 500.
  await page.route('**/_serverFn/**', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    return Buffer.from(id, 'base64url').toString().includes('getCashFlowFn')
      ? route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
      : route.fallback();
  });

  await choosePreset(page, 'This month');
  await expect(page.getByRole('alert')).toContainText('This page didn’t load');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('the page has the tabs and range control without sideways scroll on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await gotoHydrated(page, '/analytics');
  await expect(page.getByRole('tab', { name: 'Cash flow' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
