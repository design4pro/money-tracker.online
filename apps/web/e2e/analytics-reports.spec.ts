import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

import { at, categoryIds, createAccount, setBaseCurrency, sharedUser } from './api';
import { gotoHydrated, watchHydration } from './helpers';

const year = new Date().getUTCFullYear() - 1;
const lastOfFebruary = new Date(Date.UTC(year, 2, 0)).toISOString().slice(0, 10);

/** January to March of last year. */
const QUARTER = `from=${year}-01-01&to=${year}-03-31`;

// The tests only read the data, so one user per worker serves them all.
let auth: Cookie[] = [];
let pets = '';
let trip = '';

/**
 * USD and a Wallet. January: 30 on Pets itself, paid to Acme, tagged Trip and Work. February: 50 on Vet, a subcategory
 * of Pets, and 20 with no category. March: 500 in.
 */
test.beforeAll(async ({ browser }) => {
  ({ cookies: auth } = await sharedUser(browser, async (client) => {
    await setBaseCurrency(client);
    const accountId = await createAccount(client, 'Wallet', '1000');
    pets = (await client.send('POST', '/api/categories', { name: 'Pets', color: '#336699' })).id;
    const vet = (await client.send('POST', '/api/categories', { name: 'Vet', parentId: pets, color: '#336699' })).id;
    const payeeId = (await client.send('POST', '/api/payees', { name: 'Acme' })).id;
    trip = (await client.send('POST', '/api/tags', { name: 'Trip' })).id;
    const work = (await client.send('POST', '/api/tags', { name: 'Work' })).id;
    expect(Object.keys(await categoryIds(client))).toContain('Vet');
    const send = (body: Record<string, unknown>) =>
      client.send('POST', '/api/transactions', { accountId, type: 'expense', ...body });
    await send({
      amount: '30',
      categoryId: pets,
      payeeId,
      tagIds: [trip, work],
      time: at(`${year}-01-10`),
      note: 'Cat food',
    });
    await send({ amount: '50', categoryId: vet, time: at(`${year}-02-10`), note: 'Vet visit' });
    await send({ amount: '20', time: at(`${year}-02-12`), note: 'Cash' });
    await send({ amount: '500', type: 'income', time: at(`${year}-03-05`), note: 'Pay' });
  }));
});

test.beforeEach(async ({ context }) => {
  await context.addCookies(auth);
});

const table = (page: Page) => page.getByRole('table', { name: /^(Expenses|Income) by / });
const row = (page: Page, name: string): Locator =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name, exact: true }) });
const amounts = (page: Page, name: string) => row(page, name).locator('[data-slot="money"]');
const usd = (...values: string[]) => values.map((value) => new RegExp(`USD\\s${value.replace('.', '\\.')}$`));
const rowsControl = (page: Page) => page.getByRole('combobox', { name: 'Rows' });

async function chooseRows(page: Page, name: string) {
  await rowsControl(page).click();
  await page.getByRole('option', { name, exact: true }).click();
}

test('the Reports tab shows the pivot of the page range, with totals', async ({ page }) => {
  const hydration = watchHydration(page);
  await gotoHydrated(page, `/analytics?${QUARTER}`);
  await page.getByRole('tab', { name: 'Reports' }).click();

  await expect(page).toHaveURL(`/analytics/reports?${QUARTER}`);
  await expect(page.getByRole('tab', { name: 'Reports' })).toHaveAttribute('aria-selected', 'true');
  await expect(table(page).getByRole('columnheader')).toHaveText([
    'Category',
    `January ${year}`,
    `February ${year}`,
    `March ${year}`,
    'Total',
  ]);
  await expect(amounts(page, 'Pets')).toHaveText(usd('30.00', '50.00', '0.00', '80.00'));
  await expect(amounts(page, 'Uncategorized')).toHaveText(usd('0.00', '20.00', '0.00', '20.00'));
  await expect(amounts(page, 'Total')).toHaveText(usd('30.00', '70.00', '0.00', '100.00'));
  expect(hydration).toEqual([]);
});

test('rows, measure and grouping go into the URL and the table, and a reload keeps them', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);

  await chooseRows(page, 'Payees');
  await expect(page).toHaveURL((url) => url.searchParams.get('rows') === 'payee');
  await expect(amounts(page, 'Acme')).toHaveText(usd('30.00', '0.00', '0.00', '30.00'));

  await page.getByRole('radio', { name: 'Income', exact: true }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('measure') === 'income');
  await expect(amounts(page, 'No payee')).toHaveText(usd('0.00', '0.00', '500.00', '500.00'));

  // A new grouping or range keeps the rows and the measure.
  await page.getByRole('radio', { name: 'Quarter', exact: true }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('granularity') === 'quarter');
  await expect(table(page).getByRole('columnheader')).toHaveText(['Payee', `Q1 ${year}`, 'Total']);

  await page.reload();
  await expect(rowsControl(page)).toHaveText('Payees');
  await expect(page.getByRole('radio', { name: 'Income', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Quarter', exact: true })).toBeChecked();
  await expect(amounts(page, 'No payee')).toHaveText(usd('500.00', '500.00'));
});

test('a parent category expands to its subcategories and what is filed on it directly', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}&rows=subcategory`);
  const toggle = table(page).getByRole('button', { name: 'Pets' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(row(page, 'Vet')).toHaveCount(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(amounts(page, 'Vet')).toHaveText(usd('0.00', '50.00', '0.00', '50.00'));
  await expect(amounts(page, '(direct)')).toHaveText(usd('30.00', '0.00', '0.00', '30.00'));

  await toggle.click();
  await expect(row(page, 'Vet')).toHaveCount(0);
});

test('tag rows say that a transaction with several tags counts once in the totals', async ({ page }) => {
  const note = page.getByText(
    'A transaction with several tags counts under each of them, but only once in the totals.',
  );
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await expect(table(page)).toBeVisible();
  await expect(note).toHaveCount(0);

  await chooseRows(page, 'Tags');
  await expect(amounts(page, 'Trip')).toHaveText(usd('30.00', '0.00', '0.00', '30.00'));
  await expect(amounts(page, 'Work')).toHaveText(usd('30.00', '0.00', '0.00', '30.00'));
  await expect(amounts(page, 'Total')).toHaveText(usd('30.00', '70.00', '0.00', '100.00'));
  await expect(note).toBeVisible();
});

test('payee rows say that a refund under another payee is subtracted only from the totals', async ({ page }) => {
  const note = page.getByText(
    'A refund under a different payee, or with no payee, is subtracted only from the totals.',
  );
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await expect(table(page)).toBeVisible();
  await expect(note).toHaveCount(0);

  await chooseRows(page, 'Payees');
  await expect(amounts(page, 'Acme')).toHaveText(usd('30.00', '0.00', '0.00', '30.00'));
  await expect(note).toBeVisible();

  // Income totals are plain sums of the rows.
  await page.getByRole('radio', { name: 'Income', exact: true }).click();
  await expect(amounts(page, 'No payee')).toHaveText(usd('0.00', '0.00', '500.00', '500.00'));
  await expect(note).toHaveCount(0);
});

test('a cell opens the transactions behind its figure', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);

  // February of Pets is the vet visit, filed on its subcategory.
  await row(page, 'Pets').getByRole('link').nth(1).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/transactions' &&
      url.searchParams.get('categoryId') === pets &&
      url.searchParams.get('measure') === 'expense' &&
      url.searchParams.get('from') === `${year}-02-01` &&
      url.searchParams.get('to') === lastOfFebruary,
  );
  const main = page.locator('#main');
  await expect(main).toContainText('Vet visit');
  await expect(main).not.toContainText('Cat food');
  await expect(main).not.toContainText('Cash');
  const summary = main.getByRole('group', { name: 'List summary' });
  await expect(summary.locator('[data-slot="money"]').nth(1)).toHaveText(/USD\s50\.00$/);
  const chips = main.getByRole('list', { name: 'Active filters' });
  await expect(chips).toContainText('Report expenses, less refunds');

  // The row's total covers the whole range.
  await page.goBack();
  await row(page, 'Pets').getByRole('link').last().click();
  await expect(main).toContainText('Vet visit');
  await expect(main).toContainText('Cat food');
  await expect(main).not.toContainText('Cash');

  await gotoHydrated(page, `/analytics/reports?${QUARTER}&rows=tag`);
  await row(page, 'Trip').getByRole('link').first().click();
  await expect(page).toHaveURL((url) => url.searchParams.get('tagId') === trip);
  await expect(main).toContainText('Cat food');
});

test('the rows of what has none, "(direct)" and the totals link to their transactions too', async ({ page }) => {
  const main = page.locator('#main');
  const chips = main.getByRole('list', { name: 'Active filters' });
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await row(page, 'Uncategorized').getByRole('link').nth(1).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('categoryId') === 'none');
  await expect(chips).toContainText('No category');
  await expect(main).toContainText('Cash');
  await expect(main).not.toContainText('Vet visit');

  // The filter form shows what the link set.
  await page.getByRole('button', { name: 'Filters' }).click();
  const form = page.getByRole('search', { name: 'Filter transactions' });
  await expect(form.getByLabel('Filter by category')).toHaveValue('none');
  await expect(form.getByLabel('Report figure')).toHaveValue('expense');
  await form.getByLabel('Report figure').selectOption('');
  await form.getByLabel('Statistics').selectOption('Only counted in statistics');
  await form.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('counted') === 'true' && !url.searchParams.has('measure'));
  await expect(chips).toContainText('Counted in statistics');

  await gotoHydrated(page, `/analytics/reports?${QUARTER}&rows=subcategory`);
  await row(page, 'Pets').getByRole('button').click();
  await row(page, '(direct)').getByRole('link').first().click();
  await expect(page).toHaveURL((url) => url.searchParams.get('categoryOnly') === 'true');
  await expect(chips).toContainText('Without subcategories');
  await expect(main).toContainText('Cat food');
  await expect(main).not.toContainText('Vet visit');
  // Removing the category takes "without subcategories" with it.
  await chips.getByRole('button', { name: 'Remove filter: Category: Pets' }).click();
  await expect(page).toHaveURL((url) => !url.searchParams.has('categoryOnly'));

  for (const [rows, name, key] of [
    ['payee', 'No payee', 'payeeId'],
    ['tag', 'No tag', 'tagId'],
  ] as const) {
    await gotoHydrated(page, `/analytics/reports?${QUARTER}&rows=${rows}`);
    await row(page, name).getByRole('link').last().click();
    await expect(page).toHaveURL((url) => url.searchParams.get(key) === 'none');
    await expect(chips).toContainText(name);
    await expect(main).toContainText('Vet visit');
    await expect(main).not.toContainText('Cat food');
  }

  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await row(page, 'Total').getByRole('link').last().click();
  await expect(page).toHaveURL((url) => url.searchParams.get('netPeriod') === 'month');
  await expect(main).toContainText('Cat food');
  await expect(main).toContainText('Cash');
  await expect(main).not.toContainText('Pay');
});

test('on a phone the table scrolls sideways in its own area, under a column that stays put', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  const viewport = page.locator('#main [data-slot="scroll-area-viewport"]').filter({ has: table(page) });
  await expect(viewport).toBeVisible();
  expect(await viewport.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  const name = row(page, 'Pets').getByRole('rowheader');
  const total = amounts(page, 'Pets').last();
  const before = (await name.boundingBox())!.x;
  await expect(total).not.toBeInViewport();
  await viewport.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(total).toBeInViewport({ ratio: 1 });
  expect((await name.boundingBox())!.x).toBeCloseTo(before, 0);
});

for (const width of [375, 700]) {
  test(`at ${width}px, tabbing back left never hides a focused figure under the first column`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
    const viewport = page.locator('#main [data-slot="scroll-area-viewport"]').filter({ has: table(page) });
    const links = row(page, 'Pets').getByRole('link');
    await viewport.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await links.last().focus();

    for (const index of [2, 1, 0]) {
      await page.keyboard.press('Shift+Tab');
      await expect(links.nth(index)).toBeFocused();
      // Its middle is what is on top there, not the sticky column (WCAG 2.2, 2.4.11).
      const onTop = await links.nth(index).evaluate((link) => {
        const box = link.getBoundingClientRect();
        return link.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      });
      expect(onTop).toBe(true);
    }
  });
}

test('hidden amounts hide every figure', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await page.getByRole('button', { name: 'Hide amounts' }).click();

  await expect(amounts(page, 'Pets').getByText('••••')).toHaveCount(4);
  await expect(amounts(page, 'Total').getByText('••••')).toHaveCount(4);
  await expect(page.locator('#main')).not.toContainText(/[A-Z]{3}\s\d/);
});

const rowNames = (page: Page) => table(page).getByRole('rowheader');
const heading = (page: Page, name: string) => table(page).getByRole('columnheader', { name, exact: true });
const changes = (page: Page, name: string) => row(page, name).locator('[data-slot="change"]');
const shadedCells = (page: Page) => table(page).locator('[data-heat]');

test('a column heading sorts by it, largest first, then smallest first, and a reload keeps it', async ({ page }) => {
  const hydration = watchHydration(page);
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await expect(rowNames(page)).toHaveText(['Pets', 'Uncategorized', 'Total']);

  await heading(page, 'Total').getByRole('button').click();
  await expect(page).toHaveURL((url) => url.searchParams.get('sort') === 'total');
  await expect(heading(page, 'Total')).toHaveAttribute('aria-sort', 'descending');
  await heading(page, 'Total').getByRole('button').click();
  await expect(page).toHaveURL((url) => url.searchParams.get('order') === 'asc');
  await expect(heading(page, 'Total')).toHaveAttribute('aria-sort', 'ascending');
  await expect(rowNames(page)).toHaveText(['Uncategorized', 'Pets', 'Total']);

  await page.reload();
  await expect(rowNames(page)).toHaveText(['Uncategorized', 'Pets', 'Total']);
  // The headings are server-rendered buttons; a click before hydration does nothing.
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  expect(hydration).toEqual([]);

  await heading(page, `January ${year}`).getByRole('button').click();
  await expect(heading(page, `January ${year}`)).toHaveAttribute('aria-sort', 'descending');
  await expect(heading(page, 'Total')).not.toHaveAttribute('aria-sort');
  await expect(rowNames(page)).toHaveText(['Pets', 'Uncategorized', 'Total']);
});

test('sorting keeps subcategories under their parent, and keeps it open', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}&rows=subcategory`);
  await table(page).getByRole('button', { name: 'Pets' }).click();

  await heading(page, `January ${year}`).getByRole('button').click();
  await expect(rowNames(page)).toHaveText(['Pets', '(direct)', 'Vet', 'Uncategorized', 'Total']);

  await heading(page, `January ${year}`).getByRole('button').click();
  await expect(rowNames(page)).toHaveText(['Uncategorized', 'Pets', 'Vet', '(direct)', 'Total']);
});

test('the heatmap shades cells by size within their column and keeps every figure printed', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await expect(shadedCells(page)).toHaveCount(0);

  const heatmap = page.getByRole('button', { name: 'Heatmap' });
  await heatmap.click();
  await expect(page).toHaveURL((url) => url.searchParams.get('heatmap') === 'true');
  await expect(heatmap).toHaveAttribute('aria-pressed', 'true');

  // January and February of Pets are the largest of their columns, March is nothing; 20 of 50 is the second step.
  const cells = (name: string) => row(page, name).getByRole('cell');
  await expect(cells('Pets').nth(0)).toHaveClass(/bg-chart-seq-5/);
  await expect(cells('Pets').nth(2)).not.toHaveAttribute('data-heat');
  await expect(cells('Uncategorized').nth(1)).toHaveClass(/bg-chart-seq-2/);
  await expect(amounts(page, 'Pets')).toHaveText(usd('30.00', '50.00', '0.00', '80.00'));
  await expect(amounts(page, 'Uncategorized')).toHaveText(usd('0.00', '20.00', '0.00', '20.00'));

  await heatmap.click();
  await expect(page).toHaveURL((url) => !url.searchParams.has('heatmap'));
  await expect(shadedCells(page)).toHaveCount(0);
});

test('the change against the previous column shows on demand', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await expect(table(page).locator('[data-slot="change"]')).toHaveCount(0);

  await page.getByRole('button', { name: 'Change vs previous' }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('change') === 'true');
  await expect(changes(page, 'Pets')).toHaveText(['no previous data', /^\+67%/, /^−100%/]);
  await expect(changes(page, 'Uncategorized')).toHaveText(['no previous data', 'no previous data', /^−100%/]);
  await expect(changes(page, 'Total')).toHaveText(['no previous data', /^\+133%/, /^−100%/]);
});

/** Downloads the CSV and returns its lines. */
async function downloadCsv(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download CSV' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  return (await readFile(await download.path(), 'utf8')).split('\r\n');
}

test('the CSV holds the rows, columns and totals the table shows, in its order', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}&rows=subcategory&sort=total&order=asc`);
  const columns = `January ${year},February ${year},March ${year},Total`;
  await expect(rowNames(page)).toHaveText(['Uncategorized', 'Pets', 'Total']);
  expect(await downloadCsv(page)).toEqual([
    `Subcategory,${columns}`,
    'Uncategorized,0,20,0,20',
    'Pets,30,50,0,80',
    'Total,30,70,0,100',
    '',
  ]);

  await table(page).getByRole('button', { name: 'Pets' }).click();
  await expect(rowNames(page)).toHaveText(['Uncategorized', 'Pets', '(direct)', 'Vet', 'Total']);
  expect(await downloadCsv(page)).toEqual([
    `Subcategory,${columns}`,
    'Uncategorized,0,20,0,20',
    'Pets,30,50,0,80',
    '(direct),30,0,0,30',
    'Vet,0,50,0,50',
    'Total,30,70,0,100',
    '',
  ]);

  await page.getByRole('button', { name: 'Change vs previous' }).click();
  await expect(changes(page, 'Total')).toHaveCount(3);
  expect((await downloadCsv(page))[0]).toBe(
    `Subcategory,January ${year},January ${year} change %,February ${year},February ${year} change %,March ${year},March ${year} change %,Total`,
  );
});

test('hidden amounts hide the change figures and the shading', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}&heatmap=true&change=true`);
  await expect(changes(page, 'Pets').nth(1)).toContainText('+67%');
  await expect(shadedCells(page).first()).toBeVisible();

  await page.getByRole('button', { name: 'Hide amounts' }).click();

  for (const name of ['Pets', 'Uncategorized', 'Total']) {
    await expect(changes(page, name).getByText('••••')).toHaveCount(3);
  }
  await expect(table(page)).not.toContainText('%');
  await expect(table(page)).not.toContainText('no previous data');
  await expect(shadedCells(page)).toHaveCount(0);
  await expect(page.getByText('Shading is off while amounts are hidden.')).toBeVisible();
});

test('more than 120 columns shows what the report says about it', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?from=${year - 3}-01-01&to=${year}-12-31&granularity=week`);

  await expect(page.getByRole('alert')).toContainText(
    'The range has more than 120 buckets by week; pick a coarser granularity or a shorter range',
  );
  await expect(page.getByRole('table')).toHaveCount(0);

  await page.getByRole('radio', { name: 'Year', exact: true }).click();
  await expect(table(page)).toBeVisible();
});

test('a range with nothing in it says so', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?from=${year - 5}-01-01&to=${year - 5}-03-31`);

  await expect(page.getByText('No expenses in this range.')).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('an API error shows the page error state', async ({ page }) => {
  await gotoHydrated(page, '/analytics/reports');
  // The loader reaches the API through a server function, whose id names it; that one call answers 500.
  await page.route('**/_serverFn/**', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    return Buffer.from(id, 'base64url').toString().includes('getPivotFn')
      ? route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
      : route.fallback();
  });

  await page.getByRole('combobox', { name: 'Range preset' }).click();
  await page.getByRole('option', { name: 'This month', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('This page didn’t load');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});
