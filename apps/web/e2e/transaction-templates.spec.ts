import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { api, categoryIds, createAccount, signUpByApi } from './api';
import { gotoHydrated, openNewTransaction, rowAction, submitTransaction } from './helpers';

/** Signs up with the account Wallet, the payee Corner Shop and the tag Trip; returns the API client. */
async function seed(page: Page) {
  await signUpByApi(page);
  const client = api(page);
  await createAccount(client, 'Wallet', '100');
  await client.send('POST', '/api/payees', { name: 'Corner Shop' });
  await client.send('POST', '/api/tags', { name: 'Trip', color: '#336699' });
  return client;
}

async function expectNoViolations(page: Page, label: string) {
  // A dialog fades in; axe would measure contrast against the half-transparent frame.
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

test('a template is saved from the form, applied later, renamed and deleted without touching its transactions', async ({
  page,
}) => {
  await seed(page);
  await gotoHydrated(page, '/transactions');

  const dialog = await openNewTransaction(page);
  await dialog.getByLabel('Amount', { exact: true }).fill(' 4.50 ');
  await dialog.getByLabel('Category', { exact: true }).selectOption({ label: 'Food & drinks' });
  await dialog.getByLabel('Note', { exact: true }).fill('Flat white');
  await dialog.getByLabel('Payee', { exact: true }).selectOption({ label: 'Corner Shop' });
  await dialog.getByRole('checkbox', { name: 'Trip', exact: true }).check();
  await dialog.getByRole('button', { name: /^Templates/ }).click();
  await page.getByRole('menuitem', { name: 'Save as template…' }).click();
  const saving = page.getByRole('dialog', { name: 'Save as template' });
  await saving.getByLabel('Name').fill('Coffee run');
  await saving.getByRole('button', { name: 'Save template' }).click();
  await expect(saving).toBeHidden();
  await expect(dialog.getByRole('status')).toHaveText('Template "Coffee run" saved.');
  await submitTransaction(dialog);
  await expect(page.getByRole('row', { name: /Flat white/ })).toBeVisible();

  // A reopened dialog starts empty; applying the template fills every field and moves focus to the amount.
  const again = await openNewTransaction(page);
  await expect(again.getByLabel('Amount', { exact: true })).toHaveValue('');
  await expect(again.getByLabel('Note', { exact: true })).toHaveValue('');
  await again.getByRole('button', { name: /^Templates/ }).click();
  await page.getByRole('menuitem', { name: 'Coffee run' }).click();
  await expect(again.getByRole('status')).toHaveText('Template "Coffee run" applied.');
  await expect(again.getByLabel('Amount', { exact: true })).toHaveValue('4.5');
  await expect(again.getByLabel('Amount', { exact: true })).toBeFocused();
  await expect(again.getByLabel('Category', { exact: true })).toHaveValue(
    (await categoryIds(api(page)))['Food & drinks']!,
  );
  await expect(again.getByLabel('Note', { exact: true })).toHaveValue('Flat white');
  await expect(again.getByLabel('Payee', { exact: true })).not.toHaveValue('');
  await expect(again.getByRole('checkbox', { name: 'Trip', exact: true })).toBeChecked();
  await expect(again.getByRole('button', { name: 'Templates, Coffee run' })).toBeVisible();

  // Update keeps the template in step with the form.
  await again.getByLabel('Amount', { exact: true }).fill('5');
  await again.getByRole('button', { name: /^Templates/ }).click();
  await page.getByRole('menuitem', { name: 'Update "Coffee run"' }).click();
  await expect(again.getByRole('status')).toHaveText('Template "Coffee run" updated.');
  await submitTransaction(again);
  await expect(page.getByRole('row', { name: /Flat white/ })).toHaveCount(2);

  await gotoHydrated(page, '/settings/templates');
  await expect(page.getByRole('row', { name: /Coffee run.*Wallet.*5\.00/ })).toBeVisible();
  await rowAction(page, 'template Coffee run', 'Delete');
  await page
    .getByRole('dialog', { name: 'Delete template "Coffee run"?' })
    .getByRole('button', { name: 'Delete template' })
    .click();
  await expect(page.getByText('No templates yet. Save one from the New transaction dialog.')).toBeVisible();

  await gotoHydrated(page, '/transactions');
  for (const row of await page.getByRole('row', { name: /Flat white/ }).all()) {
    await expect(row).toContainText('Food & drinks');
  }
  await expect(page.getByRole('row', { name: /Flat white/ })).toHaveCount(2);
  await expect(page.getByRole('row', { name: /Flat white.*4\.50/ })).toBeVisible();
  const empty = await openNewTransaction(page);
  await empty.getByRole('button', { name: 'Templates' }).click();
  await expect(page.getByRole('menu')).toContainText('No templates yet. Fill the form and choose Save as template.');
});

test('a template is renamed in settings, and a taken name is refused', async ({ page }) => {
  const client = await seed(page);
  await client.send('POST', '/api/transaction-templates', { name: 'Coffee run', type: 'expense' });
  await client.send('POST', '/api/transaction-templates', { name: 'Rent', type: 'expense' });
  await gotoHydrated(page, '/settings/templates');

  await page.getByRole('button', { name: 'Rename template Rent' }).click();
  const dialog = page.getByRole('dialog', { name: 'Rename template' });
  await dialog.getByLabel('Name').fill('Coffee run');
  await dialog.getByRole('button', { name: 'Rename template' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('A template with this name already exists.');
  await dialog.getByLabel('Name').fill('Flat rent');
  await dialog.getByRole('button', { name: 'Rename template' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: /Flat rent/ })).toBeVisible();
});

for (const viewport of [
  { name: '1280', size: { width: 1280, height: 900 } },
  { name: '375', size: { width: 375, height: 812 } },
]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`the Templates menu and the settings page have no WCAG 2.2 AA violations at ${viewport.name} (${scheme})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport.size);
      await page.emulateMedia({ colorScheme: scheme });
      const client = await seed(page);
      await client.send('POST', '/api/transaction-templates', {
        name: 'A rather long template name that has to wrap or truncate at a phone width',
        type: 'expense',
        accountId: (await client.get<{ id: string }[]>('/api/accounts'))[0]!.id,
        amount: '1234.5',
      });
      await gotoHydrated(page, '/settings/templates');
      await expect(page.getByRole('table', { name: 'Transaction templates' })).toBeVisible();
      if (viewport.size.width < 768) {
        // A list: the name has the first line to itself, so it is wide enough to read and is cut only by "…".
        const name = page.getByTitle(/^A rather long template name/);
        await expect(name).toBeVisible();
        expect((await name.boundingBox())!.width).toBeGreaterThan(200);
        await expect(page.getByText('Wallet', { exact: false }).first()).toBeVisible();
      }
      await expectNoViolations(page, 'settings templates');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      const dialog = await openNewTransaction(page);
      await dialog.getByRole('button', { name: /^Templates/ }).click();
      await expect(page.getByRole('menuitem', { name: /A rather long/ })).toBeVisible();
      await expectNoViolations(page, 'templates menu open');
      await page.getByRole('menuitem', { name: /A rather long/ }).click();
      await expect(dialog.getByRole('status')).toContainText('applied');
      await expectNoViolations(page, 'template applied');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
}
