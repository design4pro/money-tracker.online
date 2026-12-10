import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, createTransaction, setBaseCurrency, signUpByApi, type Api } from './api';
import { gotoHydrated, navigateTo, openDialog, rowAction } from './helpers';

/** Signs up in USD with a Wallet and returns the API client, the account and the starter categories by name. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const accountId = await createAccount(client, 'Wallet', '1000');
  return { client, accountId, categories: await categoryIds(client) };
}

async function openTrackers(page: Page): Promise<void> {
  await gotoHydrated(page, '/trackers');
  await expect(page.getByRole('heading', { level: 1, name: 'Trackers' })).toBeVisible();
}

const trackerRow = (page: Page, name: string) => page.getByRole('row', { name: new RegExp(`^${name}`) });
const bulk = (page: Page) => page.getByRole('group', { name: 'Actions for selected transactions' });

async function createTracker(client: Api, body: Record<string, unknown>): Promise<string> {
  return (await client.send('POST', '/api/trackers', { autoAdd: false, categoryIds: [], ...body })).id;
}

test('an auto-add tracker counts its categories, and over its limit shows the share, the words and the minus', async ({
  page,
}) => {
  const { client, accountId, categories } = await seed(page);
  const food = categories['Food & drinks']!;
  await createTransaction(client, { accountId, amount: '60', note: 'Pizza night', categoryId: food });
  await createTransaction(client, { accountId, amount: '45', note: 'Bus pass' });
  await gotoHydrated(page, '/accounts');
  await navigateTo(page, 'Trackers');
  await expect(page.getByText('No trackers yet. Create one to watch spending over a date range.')).toBeVisible();

  const dialog = await openDialog(page, page.getByRole('button', { name: 'New tracker' }), 'New tracker');
  await dialog.getByLabel('Name', { exact: true }).fill('Eating out');
  await dialog.getByRole('switch', { name: 'Add transactions automatically' }).click();
  await dialog.getByRole('checkbox', { name: 'Food & drinks' }).check();
  await expect(dialog.getByText('1 of', { exact: false })).toBeVisible();
  await dialog.getByLabel('Limit', { exact: true }).fill('50');
  await dialog.getByRole('button', { name: 'Create tracker' }).click();
  await expect(dialog).toBeHidden();

  const row = trackerRow(page, 'Eating out');
  await expect(row.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '120%');
  await expect(row).toContainText('120%');
  await expect(row).toContainText('Over limit');
  await expect(row).toContainText('USD 60.00');
  await expect(row).toContainText('−USD 10.00');
  await expect(row).toContainText('1 transaction');
  await expect(row.getByText('Auto-add', { exact: true })).toBeVisible();
});

test('hand-picked transactions join and leave a tracker from the list, and the kinds filter the page', async ({
  page,
}) => {
  const { client, accountId, categories } = await seed(page);
  await createTransaction(client, { accountId, amount: '120', note: 'Train tickets' });
  await createTransaction(client, { accountId, amount: '80', note: 'Hotel night' });
  await createTransaction(client, { accountId, amount: '9', note: 'Coffee' });
  const tripId = await createTracker(client, { name: 'Trip', limit: { amount: '500', currencyCode: 'USD' } });
  await createTracker(client, { name: 'Groceries', autoAdd: true, categoryIds: [categories['Food & drinks']] });

  await gotoHydrated(page, '/transactions');
  for (const note of ['Train tickets', 'Hotel night']) {
    await page.getByRole('checkbox', { name: `Select transaction ${note}` }).check();
  }
  const dialog = await openDialog(page, bulk(page).getByRole('button', { name: 'Add to tracker' }), 'Add to tracker');
  await dialog.getByLabel('Tracker', { exact: true }).selectOption('Trip');
  await dialog.getByRole('button', { name: 'Add to tracker' }).click();
  await expect(dialog).toBeHidden();
  await expect(bulk(page).getByRole('status')).toHaveText('Added to the tracker "Trip".');

  await openTrackers(page);
  await page.getByRole('radio', { name: /^Hand-picked/ }).click();
  await expect(trackerRow(page, 'Groceries')).toBeHidden();
  await expect(trackerRow(page, 'Trip')).toContainText('USD 200.00');
  await expect(trackerRow(page, 'Trip')).toContainText('40%');
  await rowAction(page, 'tracker Trip', 'View transactions');
  await expect(page).toHaveURL(new RegExp(`trackerId=${tripId}`));
  await expect(page.getByText('Tracker: Trip')).toBeVisible();
  const figures = page.getByRole('group', { name: 'Tracker Trip' });
  await expect(figures).toContainText('Tracker spent');
  await expect(figures).toContainText('USD 200.00');
  await expect(page.getByRole('checkbox', { name: /^Select transaction / })).toHaveCount(2);

  await page.getByRole('checkbox', { name: 'Select transaction Hotel night' }).check();
  await bulk(page).getByRole('button', { name: 'Remove from tracker' }).click();
  await expect(bulk(page).getByRole('status')).toHaveText('Removed from the tracker.');
  await page.reload();
  await expect(page.getByRole('checkbox', { name: /^Select transaction / })).toHaveCount(1);
  await expect(page.getByRole('checkbox', { name: 'Select transaction Train tickets' })).toBeVisible();
});

/** The name of a tracker row and its badges, with whether each is cut and where it sits. */
async function nameAndBadges(page: Page, name: string) {
  const title = page.locator(`tbody th span[title="${name}"]`);
  const badges = title.locator('xpath=ancestor::th[1]').locator('[data-slot="badge"]');
  await expect(badges).toHaveCount(2);
  const nameBox = await title.evaluate((element) => ({
    cut: element.scrollWidth > element.clientWidth,
    bottom: element.getBoundingClientRect().bottom,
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

for (const width of [375, 1280]) {
  test(`a tracker's name is the last text to truncate, its badges below it, at ${width}px (DS1)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { client, categories } = await seed(page);
    const long = `Summer holiday in the mountains, ${'with the whole family and the dog '.repeat(4)}`.slice(0, 120);
    for (const name of ['Holiday', long]) {
      await createTracker(client, {
        name,
        autoAdd: true,
        categoryIds: [categories['Food & drinks']],
        endDate: '2999-12-31',
        limit: { amount: '1000', currencyCode: 'USD' },
      });
    }
    await openTrackers(page);

    const short = await nameAndBadges(page, 'Holiday');
    expect(short.name.cut, 'the short name is whole').toBe(false);
    const cut = await nameAndBadges(page, long);
    expect(cut.name.cut, 'the long name is cut').toBe(true);
    for (const { name, badges } of [short, cut]) {
      expect(badges.map((badge) => badge.text)).toEqual(['Auto-add', expect.stringMatching(/ days left$/)]);
      for (const badge of badges) {
        expect(badge.cut, `${badge.text} is whole`).toBe(false);
        expect(badge.top, `${badge.text} sits below the name`).toBeGreaterThanOrEqual(name.bottom);
      }
    }
    // Planning is the current section: in the bottom bar on a phone, in the sidebar on a desktop.
    const planning =
      width < 768
        ? page.getByRole('navigation', { name: 'Quick links' }).getByRole('link', { name: 'Planning' })
        : page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Trackers' });
    await expect(planning).toHaveAttribute('aria-current', width < 768 ? 'true' : 'page');
    // The amounts are whole and nothing scrolls the page sideways.
    await expect(trackerRow(page, 'Holiday')).toContainText('USD 1,000.00');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test(`the trackers page and its dialog have no WCAG 2.2 AA violations at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { client, accountId, categories } = await seed(page);
    const food = categories['Food & drinks']!;
    await createTransaction(client, { accountId, amount: '60', categoryId: food });
    await createTracker(client, {
      name: 'Eating out',
      autoAdd: true,
      categoryIds: [food],
      limit: { amount: '50', currencyCode: 'USD' },
    });
    await createTracker(client, { name: 'Trip' });
    // Each scheme is set before the page loads, so no colour transition is running when axe measures contrast.
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await openTrackers(page);
      await expect(trackerRow(page, 'Eating out')).toContainText('Over limit');
      await expectNoViolations(page, `trackers (${colorScheme})`);
      const dialog = await openDialog(page, page.getByRole('button', { name: 'New tracker' }), 'New tracker');
      await dialog.getByRole('switch', { name: 'Add transactions automatically' }).click();
      await expect(dialog.getByRole('checkbox', { name: 'Food & drinks' })).toBeVisible();
      await expectNoViolations(page, `new tracker dialog (${colorScheme})`);
    }
  });
}

async function expectNoViolations(page: Page, label: string): Promise<void> {
  // A dialog fades in; axe would measure contrast against the half-transparent frame. Endless animations are skipped.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) })),
    label,
  ).toEqual([]);
}
