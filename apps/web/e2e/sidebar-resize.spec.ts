import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { ACCOUNT_CATEGORIES } from '@mt/shared';

import { gotoHydrated, signUp, watchHydration } from './helpers';

test.use({ viewport: { width: 1280, height: 900 } });

/** Gives the signed-in user a base currency and one Cash account, Wallet, with 250. The data goes in through the API. */
async function seed(page: Page): Promise<string> {
  const settings = await page.request.put('/api/settings', { data: { baseCurrencyCode: 'USD' } });
  expect(settings.ok()).toBe(true);
  const response = await page.request.post('/api/accounts', {
    data: { name: 'Wallet', currencyCode: 'USD', category: 'cash', initialBalance: '250' },
  });
  expect(response.ok()).toBe(true);
  return ((await response.json()) as { id: string }).id;
}

/** Stores a sidebar state the way the app writes it, before a page load. */
async function setSidebarCookie(context: BrowserContext, value: string): Promise<void> {
  await context.addCookies([
    { name: 'mt_sidebar', value: encodeURIComponent(value), url: test.info().project.use.baseURL! },
  ]);
}

async function sidebarCookie(context: BrowserContext): Promise<string> {
  const cookies = await context.cookies();
  return cookies.find((cookie) => cookie.name === 'mt_sidebar')?.value ?? '';
}

/** The space the sidebar takes next to the page panel. */
async function gapWidth(page: Page): Promise<number> {
  return page.locator('[data-slot="sidebar-gap"]').evaluate((element) => element.getBoundingClientRect().width);
}

const separator = (page: Page) => page.getByRole('separator', { name: 'Sidebar width' });

/** Presses on the middle of the sidebar's edge and moves the pointer `dx` pixels in steps, without releasing. */
async function startDrag(page: Page, dx: number): Promise<void> {
  const box = await separator(page).boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 6 });
}

async function drag(page: Page, dx: number): Promise<void> {
  await startDrag(page, dx);
  await page.mouse.up();
}

test('dragging the edge resizes the sidebar, and the width survives a reload and renders without JavaScript', async ({
  page,
  browser,
  context,
}) => {
  await signUp(page);
  const hydration = watchHydration(page);
  await gotoHydrated(page, '/dashboard');
  expect(await gapWidth(page)).toBe(320);

  await drag(page, 60);
  await expect.poll(() => gapWidth(page)).toBe(380);
  await expect(separator(page)).toHaveAttribute('aria-valuenow', '380');
  expect(await sidebarCookie(context)).toContain('w%3A380');

  await gotoHydrated(page, '/dashboard');
  expect(await gapWidth(page)).toBe(380);
  expect(hydration).toEqual([]);

  const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  try {
    await noScript.addCookies(await context.cookies());
    const plain = await noScript.newPage();
    await plain.goto('/dashboard');
    expect(await gapWidth(plain)).toBe(380);
  } finally {
    await noScript.close();
  }
});

test('a drag stops at the limits, and Escape puts the start width back', async ({ page, context }) => {
  await signUp(page);
  await gotoHydrated(page, '/dashboard');
  const gap = page.locator('[data-slot="sidebar-gap"]');

  await drag(page, -300);
  await expect.poll(() => gapWidth(page)).toBe(256);
  await drag(page, 600);
  await expect.poll(() => gapWidth(page)).toBe(420);
  const saved = await sidebarCookie(context);
  expect(saved).toContain('w%3A420');

  await startDrag(page, -80);
  await expect.poll(() => gapWidth(page)).toBe(340);
  // While dragging the width follows the pointer with no transition, and no text gets selected.
  expect(await gap.evaluate((element) => getComputedStyle(element).transitionProperty)).toBe('none');
  expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe('col-resize');
  await page.keyboard.press('Escape');
  await expect.poll(() => gapWidth(page)).toBe(420);
  await page.mouse.up();
  expect(await gapWidth(page)).toBe(420);
  expect(await sidebarCookie(context)).toBe(saved);
  expect(await gap.evaluate((element) => getComputedStyle(element).transitionProperty)).toBe('width');
  expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe('auto');
});

test('the edge is a separator that the keyboard moves', async ({ page }) => {
  await signUp(page);
  await gotoHydrated(page, '/dashboard');
  const handle = separator(page);
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  // Keyboard focus shows as a 3px line in the focus colour.
  expect(await handle.evaluate((element) => getComputedStyle(element, '::after').width)).toBe('3px');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(handle).toHaveAttribute('aria-valuenow', '352');
  await expect(handle).toHaveAttribute('aria-valuetext', '352 pixels');
  await expect.poll(() => gapWidth(page)).toBe(352);
  await page.keyboard.press('Home');
  await expect(handle).toHaveAttribute('aria-valuenow', '256');
  await page.keyboard.press('End');
  await expect(handle).toHaveAttribute('aria-valuenow', '420');

  await gotoHydrated(page, '/dashboard');
  expect(await gapWidth(page)).toBe(420);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the focused edge shows its line in the focus colour, above the page panel (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signUp(page);
    await gotoHydrated(page, '/dashboard');
    const handle = separator(page);
    await handle.focus();
    // A key press keeps the focus a keyboard focus; the width ends where it started.
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    const line = () =>
      handle.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const after = getComputedStyle(element, '::after');
        const x = box.left + parseFloat(after.left) + parseFloat(after.width) / 2;
        // The focus colour as the page computes it, through an element painted with it.
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--sidebar-ring)';
        document.body.appendChild(probe);
        const ring = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return {
          width: after.width,
          colour: after.backgroundColor === ring,
          // Nothing covers the line at its top, middle or bottom.
          onTop: [4, box.height / 2, box.height - 4].every(
            (y) => document.elementFromPoint(x, box.top + y) === element,
          ),
        };
      });
    // The line fades in (`transition-colors`), so the colour is read once it has settled.
    await expect.poll(line).toEqual({ width: '3px', colour: true, onTop: true });
  });
}

test('a double-click on the edge resets the width', async ({ page, context }) => {
  await signUp(page);
  await setSidebarCookie(context, 'w:260');
  await gotoHydrated(page, '/dashboard');
  expect(await gapWidth(page)).toBe(260);
  await separator(page).dblclick();
  await expect.poll(() => gapWidth(page)).toBe(320);
  expect(await sidebarCookie(context)).toContain('w%3A320');
});

test('the account menu sets the width without dragging', async ({ page }) => {
  const email = await signUp(page);
  await gotoHydrated(page, '/dashboard');
  const trigger = page.getByRole('button', { name: `${email}, account menu` });

  await trigger.click();
  await expect(page.getByRole('group', { name: 'Sidebar width' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: /Default/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('menuitemradio', { name: /Wide/ }).click();
  await expect.poll(() => gapWidth(page)).toBe(400);

  await trigger.click();
  await expect(page.getByRole('menuitemradio', { name: /Wide/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('menuitemradio', { name: /Narrow/ }).click();
  await expect.poll(() => gapWidth(page)).toBe(256);
});

test.describe('the icon rail', () => {
  test('Ctrl+B and the header button collapse to a 64px rail and expand to the saved width', async ({
    page,
    context,
  }) => {
    await signUp(page);
    await setSidebarCookie(context, 'w:360');
    const hydration = watchHydration(page);
    await gotoHydrated(page, '/dashboard');
    const toggle = page.getByRole('button', { name: 'Toggle Sidebar' });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-controls', 'app-sidebar');

    await page.keyboard.press('Control+b');
    await expect.poll(() => gapWidth(page)).toBe(64);
    await expect(separator(page)).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // The page panel keeps the same 8px frame as next to the expanded sidebar.
    const inner = await page.locator('[data-slot="sidebar-inner"]').boundingBox();
    const panel = await page.locator('[data-slot="sidebar-inset"]').boundingBox();
    expect(Math.round(panel!.x - (inner!.x + inner!.width))).toBe(8);

    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' }).hover();
    await expect(page.getByRole('tooltip', { name: 'Dashboard' })).toBeVisible();

    await gotoHydrated(page, '/dashboard');
    expect(await gapWidth(page)).toBe(64);
    expect(hydration).toEqual([]);

    await page.keyboard.press('Control+b');
    await expect.poll(() => gapWidth(page)).toBe(360);
    await toggle.click();
    await expect.poll(() => gapWidth(page)).toBe(64);
    await toggle.click();
    await expect.poll(() => gapWidth(page)).toBe(360);
  });

  test('Enter on the edge collapses to the rail with focus on the header button, and Enter there expands', async ({
    page,
    context,
  }) => {
    await signUp(page);
    await setSidebarCookie(context, 'w:360');
    await gotoHydrated(page, '/dashboard');
    await separator(page).focus();
    await page.keyboard.press('Enter');
    const toggle = page.getByRole('button', { name: 'Toggle Sidebar' });
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => gapWidth(page)).toBe(64);
    await page.keyboard.press('Enter');
    await expect.poll(() => gapWidth(page)).toBe(360);
  });

  test('the Tab order holds only what the rail shows', async ({ page, context }) => {
    const email = await signUp(page);
    await seed(page);
    await setSidebarCookie(context, 'open:0');
    await gotoHydrated(page, '/dashboard');
    await page.getByRole('link', { name: 'money-tracker.online' }).focus();
    const names: string[] = [];
    for (let i = 0; i < 20; i++) {
      const name = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || !document.getElementById('app-sidebar')?.contains(active)) return null;
        return active.getAttribute('aria-label') ?? active.querySelector('img')?.alt ?? active.innerText.trim();
      });
      if (name === null) break;
      names.push(name);
      await page.keyboard.press('Tab');
    }
    expect(names).toEqual([
      'money-tracker.online',
      'Dashboard',
      'Accounts',
      'Transactions',
      'Planning',
      'Analytics',
      'Cash',
      'Settings',
      'Hide amounts',
      `${email}, account menu`,
    ]);
  });

  test('collapsing while an account row has focus moves focus to the header button, and leaves other focus alone', async ({
    page,
  }) => {
    await signUp(page);
    await seed(page);
    await gotoHydrated(page, '/dashboard');
    const toggle = page.getByRole('button', { name: 'Toggle Sidebar' });
    await page
      .getByRole('navigation', { name: 'Accounts' })
      .getByRole('link', { name: /Wallet/ })
      .focus();
    await page.keyboard.press('Control+b');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();

    await page.keyboard.press('Control+b');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const dashboard = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Dashboard' });
    await dashboard.focus();
    await page.keyboard.press('Control+b');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(dashboard).toBeFocused();

    // The user menu moves below Hide amounts in the rail and keeps focus both ways.
    const account = page.getByRole('button', { name: /account menu$/ });
    await account.focus();
    await page.keyboard.press('Control+b');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(account).toBeFocused();
    await page.keyboard.press('Control+b');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(account).toBeFocused();
  });

  test('Planning opens a menu of its pages', async ({ page, context }) => {
    await signUp(page);
    await setSidebarCookie(context, 'open:0');
    await gotoHydrated(page, '/dashboard');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Planning' }).click();
    const menu = page.getByRole('menu', { name: 'Planning' });
    await expect(menu.getByRole('menuitem')).toHaveText(['Budget', 'Goals', 'Trackers', 'Recurring']);
    await menu.getByRole('menuitem', { name: 'Goals' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Goals' })).toBeVisible();
    await expect(menu).toBeHidden();
    await expect(
      page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Planning' }),
    ).toHaveAttribute('data-active', 'true');
  });

  test('an account group opens a popover of balances, and its button carries the pill on the account page', async ({
    page,
    context,
  }) => {
    await signUp(page);
    const id = await seed(page);
    await setSidebarCookie(context, 'open:0');
    await gotoHydrated(page, '/dashboard');
    const cash = page.getByRole('navigation', { name: 'Accounts' }).getByRole('button', { name: 'Cash' });
    await cash.click();
    const popover = page.getByRole('dialog', { name: 'Cash' });
    await expect(popover).toContainText(/USD.250\.00/);
    await popover.getByRole('link', { name: /Wallet/ }).click();
    await expect(page).toHaveURL(new RegExp(`/transactions\\?accountId=${id}$`));
    await expect(popover).toBeHidden();
    await expect(cash).toHaveAttribute('data-active', 'true');
    await expect(cash).toHaveAttribute('aria-current', 'true');
    const transactions = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Transactions' });
    await expect(transactions).toHaveAttribute('aria-current', 'true');
    await expect(transactions).toHaveAttribute('data-active', 'false');
  });

  test('Tab past the end of a group popover moves on to the next group, and Shift+Tab goes back to its button', async ({
    page,
    context,
  }) => {
    await signUp(page);
    await seed(page);
    const savings = await page.request.post('/api/accounts', {
      data: { name: 'Rainy day', currencyCode: 'USD', category: 'saving', initialBalance: '100' },
    });
    expect(savings.ok()).toBe(true);
    await setSidebarCookie(context, 'open:0');
    await gotoHydrated(page, '/dashboard');
    const rail = page.getByRole('navigation', { name: 'Accounts' });

    await rail.getByRole('button', { name: 'Cash' }).focus();
    await page.keyboard.press('Enter');
    const cash = page.getByRole('dialog', { name: 'Cash' });
    await expect(cash).toBeVisible();
    // Focus starts on the popover itself; its stops are the account and "Manage accounts".
    await page.keyboard.press('Tab');
    await expect(cash.getByRole('link', { name: /Wallet/ })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cash.getByRole('link', { name: 'Manage accounts' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cash).toBeHidden();
    const next = rail.getByRole('button', { name: 'Savings' });
    await expect(next).toBeFocused();

    await page.keyboard.press('Enter');
    const popover = page.getByRole('dialog', { name: 'Savings' });
    await expect(popover).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(popover).toBeHidden();
    await expect(next).toBeFocused();
  });

  test('on a short window the rail column scrolls, so the last account group still opens', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await signUp(page);
    const settings = await page.request.put('/api/settings', { data: { baseCurrencyCode: 'USD' } });
    expect(settings.ok()).toBe(true);
    // One account of every type: one rail button per type, more than the column holds at this height.
    const responses = await Promise.all(
      ACCOUNT_CATEGORIES.map((category) =>
        page.request.post('/api/accounts', {
          data: { name: `Acct ${category}`, currencyCode: 'USD', category, initialBalance: '10' },
        }),
      ),
    );
    for (const response of responses) expect(response.ok()).toBe(true);
    await setSidebarCookie(context, 'open:0');
    await gotoHydrated(page, '/dashboard');

    const groups = page.getByRole('navigation', { name: 'Accounts' }).getByRole('button');
    await expect(groups).toHaveCount(ACCOUNT_CATEGORIES.length);
    const column = page.locator('[data-slot="sidebar-content"]');
    const { overflows, overflowY } = await column.evaluate((element) => ({
      overflows: element.scrollHeight > element.clientHeight,
      overflowY: getComputedStyle(element).overflowY,
    }));
    expect(overflows).toBe(true);
    expect(overflowY).toBe('auto');

    // Playwright scrolls the button into view and checks nothing covers it before clicking.
    await page.getByRole('navigation', { name: 'Accounts' }).getByRole('button', { name: 'Vehicles' }).click();
    const popover = page.getByRole('dialog', { name: 'Vehicles' });
    await expect(popover.getByRole('link', { name: /Acct vehicle/ })).toBeVisible();
    expect(await column.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  });
});

test('on a narrow desktop the sidebar leaves the page panel at least 440px, with JavaScript off too', async ({
  browser,
  page,
  context,
}) => {
  await signUp(page);
  await setSidebarCookie(context, 'w:420');
  await page.setViewportSize({ width: 800, height: 900 });
  await gotoHydrated(page, '/dashboard');
  expect(await gapWidth(page)).toBe(352);
  // 800 − 352 leaves 448: the 440px panel and its 8px right frame.
  expect((await page.locator('[data-slot="sidebar-inset"]').boundingBox())!.width).toBe(440);
  await expect(separator(page)).toHaveAttribute('aria-valuemax', '352');

  const noScript = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 800, height: 900 } });
  try {
    await noScript.addCookies(await context.cookies());
    const plain = await noScript.newPage();
    await plain.goto('/dashboard');
    expect(await gapWidth(plain)).toBe(352);
    expect((await plain.locator('[data-slot="sidebar-inset"]').boundingBox())!.width).toBe(440);
  } finally {
    await noScript.close();
  }
});

test('phones keep the sheet: no edge, no rail and no width choice', async ({ page, context }) => {
  const email = await signUp(page);
  await setSidebarCookie(context, 'w:400,open:0');
  await page.setViewportSize({ width: 375, height: 812 });
  await gotoHydrated(page, '/dashboard');
  await expect(separator(page)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Quick links' })).toBeVisible();

  const toggle = page.getByRole('button', { name: 'Toggle Sidebar' });
  await expect(toggle).not.toHaveAttribute('aria-controls');
  await toggle.click();
  const sheet = page.getByRole('dialog', { name: 'Sidebar' });
  await expect(sheet).toBeVisible();
  // The open sheet is modal, so the button behind it is out of the accessibility tree.
  await expect(page.locator('[data-sidebar="trigger"]')).toHaveAttribute('aria-expanded', 'true');
  expect((await sheet.boundingBox())!.width).toBeCloseTo(288);
  // The full tree: the accounts section with its options, not the rail's group buttons.
  await expect(sheet.getByRole('button', { name: 'Account list options' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Planning' })).toHaveAttribute('aria-expanded', 'false');

  await sheet.getByRole('button', { name: `${email}, account menu` }).click();
  await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByText('Sidebar width')).toHaveCount(0);
});
