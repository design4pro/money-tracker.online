import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Cookie, type Page } from '@playwright/test';

import { sharedUser } from './api';
import { gotoHydrated, PASSWORD, signOut, uniqueEmail } from './helpers';

// `POST /api/demo` allows three starts per minute and address (`DEMO_LIMITER`), so only the tests that need a real
// demo start one: the flow, the sign-up path and the expiry. The error states and the accessibility of `/demo` answer
// the request themselves. Those three tests run serially and without retries: a retry would be a fourth start within
// the minute and get a 429. A run starts from a fresh limiter state (`apps/web/.wrangler/state/v3/ratelimit`).
//
// DEMO_ENABLED=true and Cloudflare's always-pass Turnstile test keys come from `apps/api/.dev.vars` (copied from
// `.dev.vars.example` by the `dev-port` skill and CI). The widget is Cloudflare's own, so every test on `/demo` that
// sends the request needs `challenges.cloudflare.com` to be reachable.

// A demo start stores fixture quotes (provider `sample`) for the days before the oldest stored rate, and the local
// seeding route (`dev-sample`, used by sample-data.spec.ts) never replaces them, so a user it seeds afterwards would
// have days without a rate. Seeding once first stores the dev quotes for those days, and the demo adds nothing.
test.beforeAll(async ({ browser }) => {
  await sharedUser(browser, (client) => client.send('POST', '/api/dev/sample-data', { seed: 1 }));
});

const BANNER = /You're exploring a demo with sample data\./;

/** Runs axe against WCAG 2.2 AA (contrast included) and expects no violations. */
async function expectNoViolations(page: Page, label: string): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        // A cancelled animation (a chart redrawn) rejects `finished`; it is over either way.
        .map((a) => a.finished.catch(() => undefined)),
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

/** Opens `/demo` and waits for the dashboard of the new demo account. */
async function startDemo(page: Page): Promise<void> {
  await page.goto('/demo');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
}

/** Whether a browser holding only these cookies is still signed in: the API answers 401 once the user is gone. */
async function stillSignedIn(browser: Browser, cookies: Cookie[]): Promise<boolean> {
  const context = await browser.newContext();
  try {
    await context.addCookies(cookies);
    const response = await context.request.get('/api/accounts');
    return response.status() !== 401;
  } finally {
    await context.close();
  }
}

test.describe('real demo starts', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });

  test('a demo visitor lands on a filled dashboard with the banner, refused controls disabled, and sign out removes the demo', async ({
    page,
    browser,
  }) => {
    await startDemo(page);

    for (const name of ['Balance trend', 'Net worth', 'Cash flow', 'Latest transactions', 'Goals']) {
      const widget = page.getByRole('region', { name, exact: true });
      await expect(widget, name).toBeVisible();
      await expect(widget.getByText(/could not be loaded|^No |^Nothing |^Add an account/), name).toHaveCount(0);
    }

    const banner = page.getByRole('region', { name: BANNER });
    await expect(banner).toContainText(/It resets in (3 h 5\d|4 h 0) min\./);
    await expect(banner.getByRole('button', { name: 'Sign up' })).toBeVisible();
    // The header keeps the page's one orange button; the banner's is an outline.
    await expect(banner.getByRole('button', { name: 'Sign up' })).toHaveClass(/border/);

    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expectNoViolations(page, `dashboard with the banner, ${scheme}`);
    }
    await page.emulateMedia({ colorScheme: 'light' });

    // The settings page shows what a demo may not do, disabled and with the reason.
    await gotoHydrated(page, '/settings/data');
    await expect(banner).toBeVisible();
    await expect(page.getByLabel('Backup file')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Restore backup' })).toBeDisabled();
    await expect(page.getByText('Restoring a backup is not available in the demo.')).toBeVisible();
    await expect(page.getByLabel(/^Type .* to confirm$/)).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Delete my account and data' })).toBeDisabled();
    await expect(page.getByText(/Deleting the account is not available in the demo/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Download full backup (JSON)' })).toBeVisible();

    await gotoHydrated(page, '/settings/sign-in');
    await expect(page.getByRole('button', { name: 'Add passkey' })).toBeDisabled();
    await expect(page.getByText('Adding a passkey is not available in the demo.')).toBeVisible();

    const cookies = await page.context().cookies();
    expect(await stillSignedIn(browser, cookies)).toBe(true);
    await signOut(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Sign in' })).toBeVisible();
    expect(await stillSignedIn(browser, cookies), 'the demo user is gone').toBe(false);
  });

  test('"Sign up" in the banner discards the demo and opens an empty account', async ({ page, browser }) => {
    await startDemo(page);
    const cookies = await page.context().cookies();

    await page.getByRole('region', { name: BANNER }).getByRole('button', { name: 'Sign up' }).click();
    await expect(page).toHaveURL(/\/login\?mode=sign-up$/);
    await expect(page.getByLabel('Name')).toBeVisible();
    expect(await stillSignedIn(browser, cookies), 'the demo user is gone').toBe(false);

    await page.getByLabel('Name').fill('E2E User');
    await page.getByLabel('Email').fill(uniqueEmail());
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
    expect(await (await page.request.get('/api/accounts')).json()).toEqual([]);
  });

  test('at the expiry the visitor is signed out and lands on the sign-in page with a notice', async ({ page }) => {
    await page.clock.install();
    await startDemo(page);
    await expect(page.getByRole('region', { name: BANNER })).toBeVisible();

    await page.clock.fastForward('04:00:05');

    await expect(page).toHaveURL(/\/login\?demo=ended$/);
    await expect(page.getByRole('status')).toContainText('Your demo has ended');
    await expect(page.getByRole('heading', { level: 2, name: 'Sign in' })).toBeVisible();
  });
});

for (const [status, error, reason, canRetry] of [
  [404, 'not_found', 'The demo is not available right now.', false],
  [429, 'rate_limited', 'Too many demos were started from your network.', true],
  [503, 'demo_capacity', 'The demo is full right now.', true],
  [403, 'challenge_failed', 'The security check did not pass.', true],
  [503, 'challenge_unavailable', 'The security check is not available right now.', true],
  [429, 'demo_address_daily_limit', 'Your network has started the most demos allowed for today.', false],
  [503, 'demo_daily_limit', "Today's demos have all been used.", false],
] as const) {
  test(`/demo explains ${error} and offers sign-up`, async ({ page }) => {
    await page.route('**/api/demo', (route) => route.fulfill({ status, json: { error } }));
    await page.goto('/demo');

    await expect(page.getByRole('heading', { level: 1, name: 'The demo did not start' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(reason);
    await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/login?mode=sign-up');
    await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(canRetry ? 1 : 0);
    await expect(page).toHaveURL(/\/demo$/);
  });
}

/** Answers every demo start with a refusal and collects the token each one sent. */
async function refuseStarts(page: Page, status: number, error: string): Promise<unknown[]> {
  const tokens: unknown[] = [];
  await page.route('**/api/demo', (route) => {
    tokens.push((route.request().postDataJSON() as { token?: unknown }).token);
    return route.fulfill({ status, json: { error } });
  });
  return tokens;
}

test('/demo sends the Turnstile token, and "Try again" gets a new one and sends it', async ({ page }) => {
  const tokens = await refuseStarts(page, 403, 'challenge_failed');
  await page.goto('/demo');
  await expect(page.getByRole('alert')).toContainText('The security check did not pass.');
  expect(tokens).toEqual(['XXXX.DUMMY.TOKEN.XXXX']);

  await page.getByRole('button', { name: 'Try again' }).click();

  await expect.poll(() => tokens).toEqual(['XXXX.DUMMY.TOKEN.XXXX', 'XXXX.DUMMY.TOKEN.XXXX']);
  await expect(page.getByRole('alert')).toContainText('The security check did not pass.');
});

test('/demo says when the security check cannot load, and loads it again on "Try again"', async ({ page }) => {
  const tokens = await refuseStarts(page, 503, 'demo_capacity');
  await page.route('https://challenges.cloudflare.com/**', (route) => route.abort());
  await page.goto('/demo');

  await expect(page.getByRole('alert')).toHaveText(
    'The security check could not load. Check that nothing blocks challenges.cloudflare.com, then try again.',
  );
  await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
  expect(tokens).toEqual([]);

  await page.unroute('https://challenges.cloudflare.com/**');
  await page.getByRole('button', { name: 'Try again' }).click();

  await expect(page.getByRole('alert')).toContainText('The demo is full right now.');
  expect(tokens).toHaveLength(1);
});

test('/demo says the security check could not load when the widget cannot be drawn', async ({ page }) => {
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "window.turnstile = { render() { throw new Error('cannot draw'); }, reset() {}, remove() {} };",
    }),
  );
  await page.goto('/demo');

  await expect(page.getByRole('alert')).toContainText('The security check could not load.');
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('/demo moves focus to the failure heading when a retry fails again', async ({ page }) => {
  await page.route('**/api/demo', (route) => route.fulfill({ status: 503, json: { error: 'demo_capacity' } }));
  await page.goto('/demo');
  const heading = page.getByRole('heading', { level: 1, name: 'The demo did not start' });
  await expect(heading).toBeVisible();

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
});

test('/demo shows the progress while the demo starts, and passes axe in light and dark, then fails soft', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let sent = false;
  await page.route('**/api/demo', async (route) => {
    sent = true;
    await gate;
    await route.fulfill({ status: 503, json: { error: 'demo_capacity' } });
  });
  await page.goto('/demo');
  // The request carries a token, so by now the widget is on the card.
  await expect.poll(() => sent).toBe(true);
  await expect(page.getByRole('heading', { level: 1, name: 'Preparing your demo...' })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Preparing your demo' })).toBeVisible();

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // The bar pulses for ever, which axe measures at its faintest; the text around it is what contrast checks.
    await expectNoViolations(page, `/demo preparing, ${scheme}`);
  }

  release();
  await expect(page.getByRole('heading', { level: 1, name: 'The demo did not start' })).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expectNoViolations(page, `/demo failed, ${scheme}`);
  }
});

test('a visitor who is signed in is sent to their dashboard instead of a new demo', async ({ page }) => {
  const email = uniqueEmail();
  await page.request.post('/api/auth/sign-up/email', {
    data: { name: 'E2E User', email, password: PASSWORD },
    headers: { origin: new URL(test.info().project.use.baseURL!).origin },
  });
  await page.goto('/demo');
  await expect(page).toHaveURL(/\/dashboard$/);
  expect((await (await page.request.get('/api/auth/get-session')).json()).user.email).toBe(email);
});
