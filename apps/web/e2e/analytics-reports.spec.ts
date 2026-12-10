import { expect, test, type Cookie, type Locator, type Page } from '@playwright/test';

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

test('a cell opens the transactions behind its figure', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);

  // February of Pets is the vet visit, filed on its subcategory.
  await row(page, 'Pets').getByRole('link').nth(1).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/transactions' &&
      url.searchParams.get('categoryId') === pets &&
      url.searchParams.get('type') === 'expense' &&
      url.searchParams.get('from') === `${year}-02-01` &&
      url.searchParams.get('to') === lastOfFebruary,
  );
  const main = page.locator('#main');
  await expect(main).toContainText('Vet visit');
  await expect(main).not.toContainText('Cat food');
  await expect(main).not.toContainText('Cash');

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

test('a note says why a figure can differ from its transaction list', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);

  await expect(
    page.getByText(
      'A figure can differ from its transaction list. The list may include transactions left out of statistics, and it doesn’t show refunds already subtracted from the figure.',
    ),
  ).toBeVisible();
});

test('hidden amounts hide every figure', async ({ page }) => {
  await gotoHydrated(page, `/analytics/reports?${QUARTER}`);
  await page.getByRole('button', { name: 'Hide amounts' }).click();

  await expect(amounts(page, 'Pets').getByText('••••')).toHaveCount(4);
  await expect(amounts(page, 'Total').getByText('••••')).toHaveCount(4);
  await expect(page.locator('#main')).not.toContainText(/[A-Z]{3}\s\d/);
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
