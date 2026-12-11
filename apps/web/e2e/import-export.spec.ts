import { expect, test, type Page } from '@playwright/test';

import type { ImportBatchDto } from '@mt/shared';

import { api, createAccount, signUpByApi } from './api';
import { gotoHydrated, navigateTo, watchHydration } from './helpers';

const HEADER = 'date,account,type,amount,note';
const LUNCH_AND_REFUND = ['2026-01-10,Wallet,expense,12.50,Lunch', '2026-01-11,Wallet,income,40,Refund'];

const csv = (...lines: string[]) => ({
  name: 'transactions.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from([HEADER, ...lines, ''].join('\n')),
});

/** Signs up with a Wallet account through the API; with `imported`, Lunch and Refund come in as one CSV import. */
async function seed(page: Page, { balance = '100', imported = false } = {}): Promise<void> {
  await signUpByApi(page);
  await createAccount(api(page), 'Wallet', balance);
  if (imported) {
    await api(page).send('POST', '/api/import/transactions', { csv: [HEADER, ...LUNCH_AND_REFUND, ''].join('\n') });
  }
}

async function openDataPage(page: Page): Promise<void> {
  await gotoHydrated(page, '/settings/data');
  await expect(page.getByRole('heading', { level: 1, name: 'Import and export' })).toBeVisible();
}

test('a CSV file with a bad row is refused as a whole, with the row named', async ({ page }) => {
  await seed(page);
  await openDataPage(page);
  await expect(page.getByText('No imports yet.')).toBeVisible();

  await page
    .getByLabel('CSV file')
    .setInputFiles(csv('2026-01-10,Wallet,expense,5,ok', '2026-01-11,Nowhere,expense,5,bad'));
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('alert')).toContainText('Row 3: unknown account "Nowhere"');
  await expect(page.getByRole('button', { name: /^Import \d/ })).toHaveCount(0);
});

test('a CSV file is checked and imported, and its rows are listed', async ({ page }) => {
  await seed(page);
  await openDataPage(page);

  await page.getByLabel('CSV file').setInputFiles(csv(...LUNCH_AND_REFUND));
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('status')).toContainText('2 transactions are ready');
  await page.getByRole('button', { name: 'Import 2 transactions' }).click();
  await expect(page.getByText('Imported 2 transactions.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Earlier imports' }).getByRole('row', { name: /2\s+2/ })).toBeVisible();

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Lunch/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Refund/ })).toBeVisible();
});

test('the CSV export has the imported rows and is sent with the session cookie', async ({ page }) => {
  await seed(page, { imported: true });

  const response = await page.request.get('/api/export/transactions.csv');
  expect(response.headers()['content-type']).toContain('text/csv');
  const text = await response.text();
  expect(text).toContain('2026-01-10T12:00:00.000Z,Wallet,expense,12.5,');
  expect(text).toContain(',Refund');
});

test.describe('in a time zone other than the server one', () => {
  // The worker renders in UTC; Warsaw is one or two hours ahead of it all year.
  test.use({ timezoneId: 'Europe/Warsaw' });

  test('the time of an earlier import is the local one and hydrates without a mismatch', async ({ page }) => {
    await seed(page, { imported: true });
    const [batch] = await api(page).get<ImportBatchDto[]>('/api/import/batches');
    const hydration = watchHydration(page);
    await openDataPage(page);

    const local = await page.evaluate(
      (createdAt) =>
        new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(createdAt)),
      batch!.createdAt,
    );
    const imports = page.getByRole('table', { name: 'Earlier imports' });
    const when = imports.getByRole('row').nth(1).getByRole('cell').first();
    await expect(when).toContainText(local);
    expect(hydration).toEqual([]);

    // The server-rendered sizers already take the width the local text needs, so the text appearing shifts nothing.
    const widths = await when.locator('time > span').evaluateAll((spans) =>
      spans.map((span) => ({
        sizer: span.getAttribute('aria-hidden') === 'true',
        width: span.getBoundingClientRect().width,
      })),
    );
    const shown = widths.filter((span) => !span.sizer);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.width).toBeLessThanOrEqual(Math.max(...widths.filter((span) => span.sizer).map((s) => s.width)));
  });
});

test('an import is undone from the list of earlier imports', async ({ page }) => {
  await seed(page, { imported: true });
  await openDataPage(page);

  await page.getByRole('button', { name: /^Undo import of 2 transactions/ }).click();
  // An undone import keeps its button, disabled, and the button says why.
  const undone = page.getByRole('button', { name: /^Undone: import of 2 transactions/ });
  await expect(undone).toBeDisabled();
  await expect(undone).toHaveText('Undone');

  await navigateTo(page, 'Transactions');
  await expect(page.getByRole('row', { name: /Lunch/ })).toHaveCount(0);
});

test.describe('on a 375px phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the earlier imports fit the screen, with Undo fully visible', async ({ page }) => {
    await seed(page, { imported: true });
    await openDataPage(page);

    const undo = page.getByRole('button', { name: /^Undo import of 2 transactions/ });
    await expect(undo).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    const box = (await undo.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    // The list shows each count with its label, since the table header is hidden.
    await expect(page.getByRole('table', { name: 'Earlier imports' })).toContainText('Imported 2');
  });
});

test('the preview says how many payee names are ignored, and their rows import with no payee', async ({ page }) => {
  await seed(page);
  await api(page).send('POST', '/api/payees/ignored-names', { name: 'Card Payment' });
  await openDataPage(page);

  await page.getByLabel('CSV file').setInputFiles({
    name: 'bank.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      [
        'date,account,type,amount,payee',
        '2026-01-10,Wallet,expense,5,CARD PAYMENT',
        '2026-01-11,Wallet,expense,6,Corner Cafe',
        '',
      ].join('\n'),
    ),
  });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('status')).toContainText('creating 1 new payees and 0 new tags. 1 payee name ignored.');
  await page.getByRole('button', { name: 'Import 2 transactions' }).click();
  await expect(page.getByText('Imported 2 transactions.')).toBeVisible();

  const payees = await api(page).get<{ name: string }[]>('/api/payees');
  expect(payees.map((p) => p.name)).toEqual(['Corner Cafe']);
});

test('columns with other names are mapped, and new payees and tags are created', async ({ page }) => {
  await seed(page, { balance: '0' });
  await openDataPage(page);

  await page.getByLabel('CSV file').setInputFiles({
    name: 'bank.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      ['Day,Wallet name,Kind,Sum,Who,Labels', '2026-01-10,Wallet,expense,9.99,Corner Cafe,trip; coffee', ''].join('\n'),
    ),
  });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('alert')).toContainText('missing columns: date, account, type, amount');

  await page.getByLabel('date (required)').selectOption('Day');
  await page.getByLabel('account (required)').selectOption('Wallet name');
  await page.getByLabel('type (required)').selectOption('Kind');
  await page.getByLabel('amount (required)').selectOption('Sum');
  await page.getByLabel('payee', { exact: true }).selectOption('Who');
  await page.getByLabel('tags', { exact: true }).selectOption('Labels');
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByRole('status')).toContainText('creating 1 new payees and 2 new tags');
  await page.getByRole('button', { name: 'Import 1 transactions' }).click();
  await expect(page.getByText('Imported 1 transactions.')).toBeVisible();

  const payees = await (await page.request.get('/api/payees')).json();
  expect(payees.map((p: { name: string }) => p.name)).toEqual(['Corner Cafe']);
  const tags = await (await page.request.get('/api/tags')).json();
  expect(tags.map((t: { name: string }) => t.name).sort()).toEqual(['coffee', 'trip']);
});
