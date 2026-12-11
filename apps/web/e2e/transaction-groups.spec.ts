import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

import { api, createAccount, createTransaction, setBaseCurrency, signUpByApi } from './api';
import { gotoHydrated, openDialog } from './helpers';

/** Signs up in USD with Wallet and an expense per entry, and returns their ids by note. */
async function seed(page: Page, expenses: [amount: string, note: string][]): Promise<Record<string, string>> {
  await signUpByApi(page);
  const client = api(page);
  await setBaseCurrency(client, 'USD');
  const accountId = await createAccount(client, 'Wallet', '1000');
  const ids: Record<string, string> = {};
  for (const [amount, note] of expenses) ids[note] = await createTransaction(client, { accountId, amount, note });
  return ids;
}

async function openTransactions(page: Page, query = ''): Promise<void> {
  await gotoHydrated(page, `/transactions${query}`);
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
}

async function openGroups(page: Page): Promise<void> {
  await gotoHydrated(page, '/transaction-groups');
  await expect(page.getByRole('heading', { name: 'Transaction groups', level: 1 })).toBeVisible();
}

/** A filter that keeps every expense and, being more than a date range, lists group members one by one. */
const MEMBERS = '?type=expense';

const bulk = (page: Page) => page.getByRole('group', { name: 'Actions for selected transactions' });

/** Ticks the rows by note and puts them into a new group through the bulk bar. */
async function groupRows(page: Page, notes: string[], name: string, note?: string): Promise<void> {
  for (const text of notes) await page.getByRole('checkbox', { name: `Select transaction ${text}` }).check();
  const dialog = await openDialog(page, bulk(page).getByRole('button', { name: 'Add to group' }), 'Add to group');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  if (note) await dialog.getByLabel('Note', { exact: true }).fill(note);
  await dialog.getByRole('button', { name: 'Add to group' }).click();
  await expect(dialog).toBeHidden();
  await expect(bulk(page).getByRole('status')).toHaveText(`Added to the new group "${name}".`);
}

test('selected rows become a group that the page lists with count and net, and opens as a filtered list', async ({
  page,
}) => {
  await seed(page, [
    ['10.10', 'Alpha'],
    ['20.20', 'Beta'],
    ['5', 'Gamma'],
  ]);
  await openTransactions(page);
  await groupRows(page, ['Alpha', 'Beta'], 'Trip', 'Summer');

  // The members become one group row; listed one by one, each carries the group's name as a badge that links to it.
  await expect(page.getByRole('row', { name: /Trip/ })).toContainText('2 transactions');
  await openTransactions(page, MEMBERS);
  await expect(page.getByRole('row', { name: /Alpha/ }).getByRole('link', { name: /Trip/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gamma/ }).getByRole('link', { name: /Trip/ })).toHaveCount(0);

  await openGroups(page);
  const row = page.getByRole('row', { name: /Trip/ });
  await expect(row).toContainText('Summer');
  await expect(row).toContainText('2 transactions');
  const net = (await row.locator('[data-slot=money]').innerText()).trim();
  expect(net).toMatch(/30\.30/);

  // Opening the group lists its members with a chip, and the list's totals are the group's net.
  await row.getByRole('link', { name: 'Trip' }).click();
  await expect(page).toHaveURL(/\/transactions\?groupId=/);
  await expect(page.getByRole('button', { name: 'Remove filter: Group: Trip' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gamma/ })).toHaveCount(0);
  const summary = page.getByRole('group', { name: 'List summary' });
  await expect(summary).toContainText('2 transactions');
  await expect(summary).toContainText(net);
});

test('a group is renamed, grows by a row, shrinks to a dissolve with a confirm, and the transactions stay', async ({
  page,
}) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
    ['30', 'Gamma'],
  ]);
  const client = api(page);
  await openTransactions(page);
  await groupRows(page, ['Alpha', 'Beta'], 'Trip');

  await openGroups(page);
  await page.getByRole('button', { name: 'More actions for group Trip' }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit group' });
  await dialog.getByLabel('Name', { exact: true }).fill('Lisbon trip');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Lisbon trip/ })).toContainText('2 transactions');

  // A third row joins through the existing-group choice.
  await openTransactions(page);
  await page.getByRole('checkbox', { name: 'Select transaction Gamma' }).check();
  const add = await openDialog(page, bulk(page).getByRole('button', { name: 'Add to group' }), 'Add to group');
  await add.getByLabel('Group', { exact: true }).selectOption({ label: 'Lisbon trip' });
  await expect(add.getByLabel('Name', { exact: true })).toHaveCount(0);
  await add.getByRole('button', { name: 'Add to group' }).click();
  await expect(bulk(page).getByRole('status')).toHaveText('Added to the group "Lisbon trip".');
  await openGroups(page);
  await expect(page.getByRole('row', { name: /Lisbon trip/ })).toContainText('3 transactions');

  // Taking two of three out leaves one: the confirm says the group goes, and it does.
  await page.getByRole('link', { name: 'Lisbon trip' }).click();
  await expect(page.getByRole('button', { name: 'Remove filter: Group: Lisbon trip' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gamma/ })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select transaction Alpha' }).check();
  await page.getByRole('checkbox', { name: 'Select transaction Beta' }).check();
  await bulk(page).getByRole('button', { name: 'Remove from group' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete group "Lisbon trip"?' });
  await expect(confirm).toContainText(
    'This leaves fewer than 2 transactions, so the group will be deleted. Its transactions stay.',
  );
  await confirm.getByRole('button', { name: 'Delete group' }).click();
  await expect(confirm).toBeHidden();
  // The list leaves the deleted group's filter and still has every transaction.
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole('row', { name: /Alpha/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gamma/ })).toBeVisible();
  expect(await client.get<unknown[]>('/api/transaction-groups')).toEqual([]);
});

test('removing one row of three keeps the group without a confirm', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
    ['30', 'Gamma'],
  ]);
  const client = api(page);
  await openTransactions(page);
  await groupRows(page, ['Alpha', 'Beta', 'Gamma'], 'Trip');

  await page.getByRole('link', { name: 'Group: Trip' }).click();
  await expect(page.getByRole('button', { name: 'Remove filter: Group: Trip' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Gamma/ })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select transaction Gamma' }).check();
  await bulk(page).getByRole('button', { name: 'Remove from group' }).click();
  await expect(bulk(page).getByRole('status')).toHaveText('Removed from the group.');
  await expect(page.getByRole('row', { name: /Gamma/ })).toHaveCount(0);
  const [group] = await client.get<{ summary: { count: number } }[]>('/api/transaction-groups');
  expect(group?.summary.count).toBe(2);
});

test('a group is deleted from the page and its transactions remain', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
  ]);
  const client = api(page);
  await openTransactions(page);
  await groupRows(page, ['Alpha', 'Beta'], 'Trip');

  await openGroups(page);
  await page.getByRole('button', { name: 'More actions for group Trip' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const confirm = page.getByRole('dialog', { name: 'Delete group "Trip"?' });
  await expect(confirm).toContainText('Its transactions stay.');
  await confirm.getByRole('button', { name: 'Delete group' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('No groups yet. Select transactions in the list and choose Add to group.')).toBeVisible();
  const { items } = await client.get<{ items: unknown[] }>('/api/transactions');
  expect(items).toHaveLength(2);
});

test('a row that is in a group cannot join another and the refusal names the group', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
    ['30', 'Gamma'],
    ['40', 'Delta'],
  ]);
  await openTransactions(page);
  await groupRows(page, ['Alpha', 'Beta'], 'Trip');
  await groupRows(page, ['Gamma', 'Delta'], 'Flat');

  await openTransactions(page, MEMBERS);
  await page.getByRole('checkbox', { name: 'Select transaction Alpha' }).check();
  const dialog = await openDialog(page, bulk(page).getByRole('button', { name: 'Add to group' }), 'Add to group');
  await dialog.getByLabel('Group', { exact: true }).selectOption({ label: 'Flat' });
  await dialog.getByRole('button', { name: 'Add to group' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Already in another group: Trip. Remove them from it first.');
});

test('the groups page searches, sorts, and shows its empty state', async ({ page }) => {
  await seed(page, [
    ['10', 'Alpha'],
    ['20', 'Beta'],
    ['30', 'Gamma'],
    ['40', 'Delta'],
  ]);
  await openGroups(page);
  await expect(page.getByText('No groups yet. Select transactions in the list and choose Add to group.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to transactions' })).toBeVisible();

  await openTransactions(page);
  await groupRows(page, ['Alpha', 'Beta'], 'Trip', 'Summer flights');
  await groupRows(page, ['Gamma', 'Delta'], 'Flat');
  await openGroups(page);

  const names = page.getByRole('table', { name: 'Transaction groups' }).getByRole('link');
  await page.getByLabel('Sort groups').selectOption({ label: 'Name A to Z' });
  await expect(names).toHaveText(['Flat', 'Trip']);
  await page.getByLabel('Sort groups').selectOption({ label: 'Net, low to high' });
  await expect(names).toHaveText(['Flat', 'Trip']);
  await page.getByLabel('Sort groups').selectOption({ label: 'Net, high to low' });
  await expect(names).toHaveText(['Trip', 'Flat']);

  await page.getByLabel('Search groups').fill('flights');
  await expect(names).toHaveText(['Trip']);
  await page.getByLabel('Search groups').fill('zzz');
  await expect(page.getByText('No groups match this search.')).toBeVisible();
});

test('the Transactions pages share a section nav and the sidebar item stays current on Groups', async ({ page }) => {
  await seed(page, []);
  await openGroups(page);
  const section = page.getByRole('navigation', { name: 'Transactions' });
  await expect(section.getByRole('link', { name: 'Groups' })).toHaveAttribute('aria-current', 'page');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Transactions' }),
  ).toHaveAttribute('aria-current', 'true');
  await section.getByRole('link', { name: 'Transactions' }).click();
  await expect(page.getByRole('heading', { name: 'Transactions', exact: true })).toBeVisible();
  await expect(section.getByRole('link', { name: 'Transactions' })).toHaveAttribute('aria-current', 'page');
});

/** Runs axe against WCAG 2.2 AA with the dialog animations finished. */
async function expectNoViolations(page: Page, label: string): Promise<void> {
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

/** Longer than a row has room for, yet short enough to stay whole in the checkbox's name. */
const LONG = 'A long description to cut';

for (const viewport of [
  { name: '375', size: { width: 375, height: 812 } },
  { name: '1280', size: { width: 1280, height: 900 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the groups page and a grouped list fit and pass axe at ${viewport.name}px (${scheme})`, async ({ page }) => {
      await page.setViewportSize(viewport.size);
      await page.emulateMedia({ colorScheme: scheme });
      await seed(page, [
        ['10', LONG],
        ['20', 'Beta'],
      ]);
      await openGroups(page);
      await expectNoViolations(page, 'empty groups page');

      await openTransactions(page);
      await groupRows(
        page,
        [LONG, 'Beta'],
        'A trip with a rather long name that must truncate in the badge and on the page',
        'And a note that is long as well, so that the second line has to be cut off too',
      );
      await expectNoViolations(page, 'grouped list');
      const sideways = () => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(await sideways(), 'list scrolls sideways').toBe(false);

      await openGroups(page);
      await expect(page.getByRole('row', { name: /A trip with a rather long name/ })).toBeVisible();
      await expectNoViolations(page, 'groups page');
      if (viewport.size.width < 640) {
        // The bottom bar keeps Transactions current on the groups page.
        await expect(
          page.getByRole('navigation', { name: 'Quick links' }).getByRole('link', { name: 'Transactions' }),
        ).toHaveAttribute('aria-current', 'true');
      }
      expect(await sideways(), 'groups page scrolls sideways').toBe(false);
      const box = await page.getByRole('link', { name: /A trip with a rather long name/ }).boundingBox();
      expect(box?.width ?? 0).toBeGreaterThan(80);
    });
  }
}

test.describe('Touch targets', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });

  /** The link's `::after` tap area: its height, and the rows of it that a tap on the link's centre line misses. */
  const tapArea = (link: Locator) =>
    link.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const after = getComputedStyle(el, '::after');
      const height = parseFloat(after.height);
      const top = box.top + parseFloat(after.top) - height / 2;
      const x = box.left + Math.min(box.width, 24) / 2;
      const missed: number[] = [];
      // The list's first row sits at the table container's clipping edge, which cuts the target's top pixel.
      for (let y = top + 1.5; y < top + height; y += 1) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || !el.contains(hit)) missed.push(Math.floor(y - top));
      }
      return { height, missed, rowHeight: box.height };
    });

  test('the group row, the group badge and the group name link take taps over 44px without a taller row', async ({
    page,
  }) => {
    await seed(page, [
      ['10', 'Alpha'],
      ['20', 'Beta'],
    ]);
    await openTransactions(page);
    await groupRows(page, ['Alpha', 'Beta'], 'Trip');

    const onGroupRow = await tapArea(page.getByRole('link', { name: 'Group: Trip' }));
    expect(onGroupRow.height).toBeGreaterThanOrEqual(44);
    expect(onGroupRow.missed, 'rows of the group row target that a tap misses').toEqual([]);
    expect(onGroupRow.rowHeight).toBeLessThan(30);

    await openTransactions(page, MEMBERS);
    const badge = page.getByRole('row', { name: /Alpha/ }).getByRole('link', { name: /Trip/ });
    const inRow = await tapArea(badge);
    expect(inRow.height).toBeGreaterThanOrEqual(44);
    expect(inRow.missed, 'rows of the badge target that a tap misses').toEqual([]);
    expect(inRow.rowHeight).toBeLessThan(30);

    await openGroups(page);
    const name = page.getByRole('link', { name: 'Trip' });
    const onPage = await tapArea(name);
    expect(onPage.height).toBeGreaterThanOrEqual(44);
    expect(onPage.missed, 'rows of the name target that a tap misses').toEqual([]);
  });

  test('a group name link scrolled under the sticky header stays below it', async ({ page }) => {
    await signUpByApi(page);
    const client = api(page);
    await setBaseCurrency(client, 'USD');
    const accountId = await createAccount(client, 'Wallet', '1000');
    for (let i = 1; i <= 16; i += 1) {
      const first = await createTransaction(client, { accountId, amount: '1', note: `Row ${i}a` });
      const second = await createTransaction(client, { accountId, amount: '1', note: `Row ${i}b` });
      await client.send('POST', '/api/transaction-groups', {
        name: `Group ${String(i).padStart(2, '0')}`,
        transactionIds: [first, second],
      });
    }
    await openGroups(page);

    const link = page.getByRole('link', { name: 'Group 08' });
    await link.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    const hit = await link.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const header = document.querySelector('header');
      const top = header?.getBoundingClientRect().bottom ?? 0;
      // A point on the link's text that the sticky header covers.
      const y = Math.min(box.top + box.height / 2, top - 1);
      const x = box.left + Math.min(box.width, 24) / 2;
      return { covered: y < box.bottom, inHeader: Boolean(document.elementFromPoint(x, y)?.closest('header')) };
    });
    expect(hit.covered).toBe(true);
    expect(hit.inHeader, 'the header paints over a link scrolled under it').toBe(true);
  });
});
