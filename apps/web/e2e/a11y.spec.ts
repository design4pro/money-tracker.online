import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Cookie, type Page } from '@playwright/test';

import { api, createAccount } from './api';
import {
  addPasskey,
  addVirtualAuthenticator,
  gotoHydrated,
  openNewTransaction,
  rowAction,
  signUp,
  uniqueEmail,
} from './helpers';

/** Runs axe against WCAG 2.2 AA (contrast included) and expects no violations. */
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

/**
 * axe skips SVG text, so chart axis labels are checked here: every tick label must take the muted text colour
 * (`text-muted-foreground`, 4.5:1 on every surface per tokens.test.ts), not the colour Recharts writes inline.
 */
async function expectMutedChartTicks(page: Page): Promise<void> {
  const ticks = page.locator('.recharts-cartesian-axis-tick-value');
  await expect(ticks.first()).toBeVisible();
  // Any text in the muted colour gives the reference value in the current mode.
  const muted = await page
    .locator('main .text-muted-foreground')
    .first()
    .evaluate((element) => getComputedStyle(element).color);
  const fills = await ticks.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).fill));
  expect(new Set(fills)).toEqual(new Set([muted]));
}

/**
 * Charts are pictures (`role="img"`) whose figures sit in the table or legend beside them, so nothing inside a
 * chart may be a Tab stop: Recharts' accessibility layer and the pie's root layer would add ones with no visible
 * focus and no name.
 */
async function expectChartsOutOfTabOrder(page: Page, count: number): Promise<void> {
  const charts = page.locator('[role="img"][data-slot="chart"]');
  await expect(charts).toHaveCount(count);
  const tabStops = await charts.evaluateAll((elements) =>
    elements.flatMap((chart) =>
      [chart, ...chart.querySelectorAll('*')]
        .filter((element) => element instanceof HTMLElement || element instanceof SVGElement)
        .filter((element) => (element as HTMLElement | SVGElement).tabIndex >= 0)
        .map((element) => `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}`),
    ),
  );
  expect(tabStops).toEqual([]);
}

/** Opens a page and waits for its level-1 heading, so axe sees the loaded page rather than the progress state. */
async function open(page: Page, path: string, heading: string): Promise<void> {
  await gotoHydrated(page, path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

/**
 * Gives the signed-in user a base currency, an account and an expense and an income for today, so the dashboard
 * and analytics draw their charts. Every dashboard widget gets its figures too: a budget line with 30 assigned for the
 * 40 expense (overspent), a goal half backed by the account, a credit card over its limit, and two monthly rules, one
 * 3 days overdue and one due tomorrow. The data goes in through the API: the screens that create it are covered by
 * their own specs, and here only the pages showing it are under test.
 */
async function seed(page: Page): Promise<void> {
  async function send<T>(method: 'POST' | 'PUT', url: string, data: unknown): Promise<T> {
    const response = await page.request.fetch(url, { method, data });
    expect(response.ok(), `${method} ${url}: ${response.status()}`).toBe(true);
    return (await response.json()) as T;
  }
  await send('PUT', '/api/settings', { baseCurrencyCode: 'USD' });
  const account = await send<{ id: string }>('POST', '/api/accounts', {
    name: 'Wallet',
    currencyCode: 'USD',
    initialBalance: '1000',
  });
  const categories = (await (await page.request.get('/api/categories')).json()) as { id: string; name: string }[];
  const food = categories.find((category) => category.name === 'Food & drinks');
  expect(food, 'default category Food & drinks').toBeDefined();
  const time = `${new Date().toISOString().slice(0, 10)}T12:00:00.000Z`;
  const transaction = { accountId: account.id, time };
  await send('POST', '/api/transactions', { ...transaction, type: 'expense', amount: '40', categoryId: food?.id });
  await send('POST', '/api/transactions', { ...transaction, type: 'income', amount: '300' });

  const line = await send<{ id: string }>('POST', '/api/budget/lines', { name: 'Food', categoryIds: [food?.id] });
  await send('PUT', `/api/budget/lines/${line.id}/assignments/${time.slice(0, 7)}`, { amount: '30' });
  const goal = await send<{ id: string }>('POST', '/api/goals', {
    name: 'Holiday',
    currencyCode: 'USD',
    targetAmount: '2520',
    targetDate: '2030-06-30',
  });
  await send('PUT', `/api/goals/${goal.id}/accounts`, { accounts: [{ accountId: account.id, sharePercent: '100' }] });
  await send('POST', '/api/accounts', {
    name: 'Card',
    category: 'credit-card',
    currencyCode: 'USD',
    initialBalance: '-1200',
    creditLimit: '1000',
  });
  const now = new Date();
  for (const [name, days] of [
    ['Gym', -3],
    ['Phone', 1],
  ] as const) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days));
    await send('POST', '/api/recurring', {
      name,
      accountId: account.id,
      type: 'expense',
      amount: '25',
      unit: 'month',
      startDate: start.toISOString().slice(0, 10),
    });
  }
}

/** A monthly rule from three months ago with its first occurrence recorded, the second skipped and the third overdue. */
async function seedOccurrences(page: Page): Promise<void> {
  const client = api(page);
  const accountId = await createAccount(client, 'Wallet', '1000');
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
  const { id } = await client.send('POST', '/api/recurring', {
    name: 'Rent',
    accountId,
    type: 'expense',
    amount: '120',
    unit: 'month',
    startDate: start.toISOString().slice(0, 10),
  });
  await client.send('POST', `/api/recurring/${id}/record`);
  await client.send('POST', `/api/recurring/${id}/skip`);
}

/** The app pages checked with data in place, each with the checks it needs beyond axe. */
const pages: {
  path: string;
  heading: string;
  label: string;
  /** Adds data only this page's check needs, before the page opens. */
  prepare?: (page: Page) => Promise<void>;
  extra?: (page: Page) => Promise<void>;
}[] = [
  {
    path: '/dashboard',
    heading: 'Dashboard',
    label: 'dashboard',
    extra: async (page) => {
      await expectMutedChartTicks(page);
      // Cash flow, Expenses structure, Recurring, Balance trend and the one sparkline of the Categories watchlist (one category is seeded).
      await expectChartsOutOfTabOrder(page, 5);
    },
  },
  {
    path: '/transactions',
    heading: 'Transactions',
    label: 'transactions',
    // One recorded occurrence, so a row carries the Recurring marker.
    prepare: async (page) => {
      const rules = (await (await page.request.get('/api/recurring')).json()) as { id: string }[];
      const response = await page.request.post(`/api/recurring/${rules[0]!.id}/record`);
      expect(response.ok(), 'record an occurrence').toBe(true);
    },
  },
  { path: '/accounts', heading: 'Accounts', label: 'accounts' },
  { path: '/settings/categories', heading: 'Categories', label: 'settings categories' },
  {
    path: '/settings/sign-in',
    heading: 'Sign-in',
    label: 'settings sign-in with a passkey',
    prepare: async (page) => {
      await addVirtualAuthenticator(page);
      await gotoHydrated(page, '/settings/sign-in');
      await addPasskey(page);
    },
  },
  {
    path: '/budget',
    heading: 'Budget',
    label: 'budget with a group, badges and notes',
    // The seeded line goes into a group, carries its leftover and has a note; the month has one too.
    prepare: async (page) => {
      const client = api(page);
      const { month, lines } = await client.get<{ month: string; lines: { id: string }[] }>('/api/budget');
      const group = await client.send('POST', '/api/budget/groups', { name: 'Everyday' });
      await client.send('PATCH', `/api/budget/lines/${lines[0]!.id}`, { groupId: group.id, carry: 'signed' });
      await client.send('PUT', `/api/budget/lines/${lines[0]!.id}/notes/${month}`, { note: 'Dinner on the 20th' });
      await client.send('PUT', `/api/budget/notes/${month}`, { note: 'Car insurance is due' });
      await client.send('POST', '/api/budget/lines', { name: 'Fun', carry: 'floor' });
    },
  },
  { path: '/goals', heading: 'Goals', label: 'goals with the Planning navigation' },
  {
    path: '/analytics',
    heading: 'Analytics',
    label: 'analytics',
    extra: (page) => expectChartsOutOfTabOrder(page, 2),
  },
];

/** The User navigation: in the sidebar on a desktop, in the opened sheet on a phone. */
async function userNav(page: Page, phone: boolean) {
  if (phone) {
    await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
    await expect(page.getByRole('dialog', { name: 'Sidebar' })).toBeVisible();
  }
  return page.getByRole('navigation', { name: 'User' });
}

/** `dialogOver` is the page the New transaction dialog is opened on. */
const viewports = [
  { name: 'desktop', size: { width: 1280, height: 900 }, dialogOver: { path: '/analytics', heading: 'Analytics' } },
  { name: 'phone', size: { width: 375, height: 812 }, dialogOver: { path: '/accounts', heading: 'Accounts' } },
] as const;

for (const viewport of viewports) {
  test.describe(`axe at ${viewport.name} width`, () => {
    test.use({ viewport: viewport.size });

    for (const scheme of ['light', 'dark'] as const) {
      test(`login, empty and error states have no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await gotoHydrated(page, '/login');
        await expectNoViolations(page, 'login');

        await page.getByLabel('Email').fill(uniqueEmail());
        await page.getByLabel('Password').fill('not the password');
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        await expectNoViolations(page, 'login with an error');
      });

      // One test per page, so each check has the whole test timeout to itself on slower CI runners.
      test(`the empty dashboard has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await signUp(page);
        await open(page, '/dashboard', 'Dashboard');
        await expectNoViolations(page, 'empty dashboard');
      });

      for (const { path, heading, label, prepare, extra } of pages) {
        test(`${label} has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await signUp(page);
          await seed(page);
          await prepare?.(page);
          await open(page, path, heading);
          await expectNoViolations(page, label);
          await extra?.(page);
        });
      }

      if (viewport.name === 'phone') {
        test(`the sidebar sheet has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await signUp(page);
          await seed(page);
          await open(page, '/analytics', 'Analytics');
          await page.getByRole('button', { name: 'Toggle Sidebar' }).click();
          await expect(page.getByRole('navigation', { name: 'Accounts' })).toBeVisible();
          await expectNoViolations(page, 'sidebar sheet');
          await page.keyboard.press('Escape');
          await expect(page.getByRole('navigation', { name: 'Accounts' })).toBeHidden();
        });
      }

      test(`the Occurrences dialog has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await signUp(page);
        await seedOccurrences(page);
        await open(page, '/recurring', 'Recurring');
        await rowAction(page, 'recurring payment Rent', 'Occurrences');
        const dialog = page.getByRole('dialog', { name: 'Occurrences of Rent' });
        const table = dialog.getByRole('table', { name: 'Occurrences of Rent' });
        // Every badge but "Due" is on screen: overdue, not paid and paid.
        for (const status of ['Overdue', 'Not paid', 'Paid']) {
          await expect(table.getByText(status, { exact: true })).toBeVisible();
        }
        await expectNoViolations(page, 'Occurrences dialog');
        // The table is a named region that Tab reaches, so a keyboard can scroll it.
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('region', { name: 'Occurrences of Rent' })).toBeFocused();

        // The match picker over it, with a transaction to pick and one that already pays an occurrence.
        const [account] = await api(page).get<{ id: string }[]>('/api/accounts');
        const time = new Date().toISOString();
        await api(page).send('POST', '/api/transactions', {
          accountId: account!.id,
          type: 'expense',
          amount: '120',
          time,
        });
        await rowAction(page, `occurrence ${await table.locator('tbody time').nth(1).innerText()}`, 'Match');
        const picker = page.getByRole('dialog', { name: 'Match a transaction' });
        await picker.getByLabel('From', { exact: true }).fill('2000-01-01');
        await picker.getByLabel('To', { exact: true }).fill('2100-01-01');
        await expect(picker.getByRole('button', { name: /Pays Rent/ })).toBeVisible();
        await expect(picker.getByRole('button', { name: /No note/ })).toBeVisible();
        await expectNoViolations(page, 'match picker');
      });

      test(`the unlink confirmation has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await signUp(page);
        const client = api(page);
        const fromAccountId = await createAccount(client, 'Wallet', '100');
        const toAccountId = await createAccount(client, 'Savings', '0');
        await client.send('POST', '/api/transfers', {
          fromAccountId,
          toAccountId,
          fromAmount: '30',
          toAmount: '30',
          time: new Date().toISOString(),
          note: 'Rainy day',
        });
        await open(page, '/transactions', 'Transactions');
        await rowAction(page, 'transfer Rainy day', 'Unlink');
        const confirm = page.getByRole('dialog', { name: 'Unlink this transfer?' });
        await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await expectNoViolations(page, 'unlink confirmation');
        await page.keyboard.press('Tab');
        await expect(confirm.getByRole('button', { name: 'Unlink transfer' })).toBeFocused();
      });

      test(`the user menu has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        const email = await signUp(page);
        await open(page, '/dashboard', 'Dashboard');
        const user = await userNav(page, viewport.name === 'phone');
        const trigger = user.getByRole('button', { name: `${email}, account menu` });
        await trigger.click();
        await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
        await expectNoViolations(page, 'user menu');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toBeHidden();
      });

      // The dots are `text-subtle`, so these check their contrast on every surface they sit on.
      test.describe(`with amounts hidden (${scheme})`, () => {
        let auth: Cookie[] = [];

        // Signing up and seeding once per worker leaves each test with only its page and axe runs.
        test.beforeAll(async ({ browser }) => {
          const context = await browser.newContext();
          try {
            const page = await context.newPage();
            await signUp(page);
            await seed(page);
            auth = await context.cookies();
          } finally {
            await context.close();
          }
        });

        test.beforeEach(async ({ context, page }) => {
          await context.addCookies(auth);
          await page.emulateMedia({ colorScheme: scheme });
        });

        if (viewport.name === 'phone') {
          test(`the sidebar sheet with amounts hidden has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
            await open(page, '/dashboard', 'Dashboard');
            const user = await userNav(page, true);
            await user.getByRole('button', { name: 'Hide amounts' }).click();
            await expect(user.getByRole('button', { name: 'Show amounts' })).toBeVisible();
            await expectNoViolations(page, 'sidebar sheet with amounts hidden');
          });
        }

        test(`the dashboard with amounts hidden has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
          await open(page, '/dashboard', 'Dashboard');
          const phone = viewport.name === 'phone';
          const user = await userNav(page, phone);
          await user.getByRole('button', { name: 'Hide amounts' }).click();
          await expect(user.getByRole('button', { name: 'Show amounts' })).toBeVisible();
          if (phone) {
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog', { name: 'Sidebar' })).toBeHidden();
          }
          await expect(page.locator('#main')).toContainText('••••');
          await expectNoViolations(page, 'amounts hidden');
          await (await userNav(page, phone)).getByRole('button', { name: 'Show amounts' }).click();
          await expect(page.locator('#main')).not.toContainText('••••');
        });
      });

      if (viewport.name === 'desktop') {
        test.describe(`the resizable sidebar and the icon rail (${scheme})`, () => {
          let auth: Cookie[] = [];
          let email = '';

          // Signing up and seeding once per worker leaves each test with only its page and axe runs.
          test.beforeAll(async ({ browser }) => {
            const context = await browser.newContext();
            try {
              const page = await context.newPage();
              email = await signUp(page);
              await seed(page);
              auth = (await context.cookies()).filter((cookie) => cookie.name !== 'mt_sidebar');
            } finally {
              await context.close();
            }
          });

          test.beforeEach(async ({ context, page }) => {
            await context.addCookies(auth);
            await page.emulateMedia({ colorScheme: scheme });
          });

          /** Opens the dashboard with the sidebar collapsed to the rail, from the saved state. */
          async function openRail(page: Page) {
            const baseURL = test.info().project.use.baseURL!;
            await page.context().addCookies([{ name: 'mt_sidebar', value: 'open%3A0', url: baseURL }]);
            await open(page, '/dashboard', 'Dashboard');
            await expect(page.getByRole('button', { name: 'Toggle Sidebar' })).toHaveAttribute(
              'aria-expanded',
              'false',
            );
          }

          test(`the focused resize handle has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
            await open(page, '/dashboard', 'Dashboard');
            await page.getByRole('separator', { name: 'Sidebar width' }).focus();
            await expectNoViolations(page, 'handle focused');
          });

          test(`the icon rail has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
            await openRail(page);
            await expectNoViolations(page, 'icon rail');
          });

          test(`the rail Planning menu has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
            await openRail(page);
            await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Planning' }).click();
            await expect(page.getByRole('menu', { name: 'Planning' })).toBeVisible();
            await expectNoViolations(page, 'rail Planning menu');
            await page.keyboard.press('Escape');
            await expect(page.getByRole('menu')).toBeHidden();
          });

          test(`a rail group popover has no WCAG 2.2 AA violations, amounts shown and hidden (${scheme})`, async ({
            page,
          }) => {
            await openRail(page);
            const group = page.getByRole('navigation', { name: 'Accounts' }).getByRole('button', { name: 'General' });
            await group.click();
            const popover = page.getByRole('dialog', { name: 'General' });
            await expect(popover).toContainText('Wallet');
            await expectNoViolations(page, 'rail group popover');
            await page.keyboard.press('Escape');
            await expect(popover).toBeHidden();

            await page.getByRole('button', { name: 'Hide amounts' }).click();
            await group.click();
            await expect(popover).toContainText('••••');
            await expectNoViolations(page, 'rail group popover with amounts hidden');
            await page.keyboard.press('Escape');
            await page.getByRole('button', { name: 'Show amounts' }).click();
          });

          test(`the account menu in the rail has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
            await openRail(page);
            await page.getByRole('button', { name: `${email}, account menu` }).click();
            await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
            await expectNoViolations(page, 'account menu in the rail');
            await page.keyboard.press('Escape');
            await expect(page.getByRole('menu')).toBeHidden();
          });
        });
      }

      test(`the New transaction dialog has no WCAG 2.2 AA violations (${scheme})`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await signUp(page);
        await seed(page);
        await open(page, viewport.dialogOver.path, viewport.dialogOver.heading);
        await openNewTransaction(page);
        await expectNoViolations(page, 'New transaction dialog');
      });
    }
  });
}
