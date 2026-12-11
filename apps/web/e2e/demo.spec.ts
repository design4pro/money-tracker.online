import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Cookie, type JSHandle, type Page } from '@playwright/test';

import { sharedUser } from './api';
import { gotoHydrated, PASSWORD, signOut, uniqueEmail } from './helpers';

// `POST /api/demo` allows three starts per minute and address (`DEMO_LIMITER`) and ten per address and UTC day, so only
// the tests that need a real demo start one: the flow, the sign-up path and the expiry. The error states and the
// accessibility of `/demo` answer the request themselves. Those three tests run serially, without retries and only in
// the first repetition of `--repeat-each`: any further start within the minute gets a 429. A run starts from a fresh
// limiter state (`apps/web/.wrangler/state/v3/ratelimit`).
//
// DEMO_ENABLED=true and Cloudflare's always-pass Turnstile test keys come from `apps/api/.dev.vars` (copied from
// `.dev.vars.example` by the `dev-port` skill and CI). The tests that cover Cloudflare's own widget (the real starts,
// the token it sends, the progress card it sits on) need `challenges.cloudflare.com` to be reachable and wait up to
// WIDGET_TIMEOUT for its token. The tests of how the page answers a refusal serve `fakeTurnstile` instead.

// A demo start stores fixture quotes (provider `sample`) for the days before the oldest stored rate, and the local
// seeding route (`dev-sample`, used by sample-data.spec.ts) never replaces them, so a user it seeds afterwards would
// have days without a rate. Seeding once first stores the dev quotes for those days, and the demo adds nothing.
test.beforeAll(async ({ browser }) => {
  await sharedUser(browser, (client) => client.send('POST', '/api/dev/sample-data', { seed: 1 }));
});

/** How long the first load of `/demo` may take, within the 30 s a hook gets. */
const WARM_UP_TIMEOUT = 25_000;

// `vite dev` compiles the modules of `/demo` on the first load, which takes longer than an assertion waits when this
// spec runs alone. The load here is answered with a refusal, so it spends no start.
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route('**/api/demo', (route) => route.fulfill({ status: 404, json: { error: 'not_found' } }));
  await fakeTurnstile(page);
  await page.goto('/demo');
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true', { timeout: WARM_UP_TIMEOUT });
  await context.close();
});

const BANNER = /You're exploring a demo with sample data\./;

/**
 * How long a wait that includes Cloudflare's widget may take. On a CI runner the dev server needs about 3 s to hydrate
 * `/demo`, and the test widget about 2 s more to give its token, which leaves no room in the default 5 s.
 */
const WIDGET_TIMEOUT = 20_000;

/** The token Cloudflare's test widget gives, which the test secret key accepts. */
const TEST_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

type FakeAnswer = 'token' | 'silence' | 'interaction';

/** The state the stand-in widget keeps on `window`, for a test to read or steer. */
interface FakeTurnstileState {
  answer: FakeAnswer;
  runs: number;
  /** The callbacks the page rendered the widget with. */
  options: {
    callback: (token: string) => void;
    'before-interactive-callback': () => void;
    'after-interactive-callback': () => void;
  };
}

/**
 * Serves a stand-in for Cloudflare's script. Each run of its widget (render or reset) answers by
 * `window.fakeTurnstile.answer`: the test token at once, nothing, or the start of a challenge for the visitor.
 */
async function fakeTurnstile(page: Page, answer: FakeAnswer = 'token'): Promise<void> {
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: fakeTurnstileScript(answer) }),
  );
}

function fakeTurnstileScript(answer: FakeAnswer): string {
  return `(() => {
    const fake = (window.fakeTurnstile = { answer: ${JSON.stringify(answer)}, runs: 0, options: null });
    const run = () => {
      fake.runs += 1;
      setTimeout(() => {
        if (fake.answer === 'token') fake.options.callback(${JSON.stringify(TEST_TOKEN)});
        if (fake.answer === 'interaction') fake.options['before-interactive-callback']();
      });
    };
    window.turnstile = {
      render(container, options) { fake.options = options; run(); return 'fake'; },
      reset() { run(); },
      remove() {},
    };
  })();`;
}

/** The stand-in widget's state in the page; `undefined` until its script has run. */
function fakeState(page: Page): Promise<JSHandle<FakeTurnstileState | undefined>> {
  return page.evaluateHandle(() => (window as { fakeTurnstile?: FakeTurnstileState }).fakeTurnstile);
}

/** How many times the stand-in widget has run. */
async function fakeRuns(page: Page): Promise<number> {
  return (await fakeState(page)).evaluate((fake) => fake?.runs ?? 0);
}

/**
 * Waits for the first run of the stand-in widget after `page.goto('/demo')`. It runs once the page has hydrated and
 * loaded its route chunk, which on a CI runner under `vite dev` takes about 4 s, so the wait gets WIDGET_TIMEOUT.
 */
async function expectFirstFakeRun(page: Page): Promise<void> {
  await expect.poll(() => fakeRuns(page), { timeout: WIDGET_TIMEOUT }).toBe(1);
}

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
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: WIDGET_TIMEOUT });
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
  test.beforeEach(() => {
    test.skip(test.info().repeatEachIndex > 0, 'A repeated real start is over the demo rate limit.');
  });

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
    // A demo has no password, so the section offers to set one.
    await expect(page.getByLabel('New password', { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Confirm new password')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Set password' })).toBeDisabled();
    await expect(page.getByText('Setting a password is not available in the demo.')).toBeVisible();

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
    await fakeTurnstile(page);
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
  await expect(page.getByRole('alert')).toContainText('The security check did not pass.', { timeout: WIDGET_TIMEOUT });
  expect(tokens).toEqual([TEST_TOKEN]);

  await page.getByRole('button', { name: 'Try again' }).click();

  await expect.poll(() => tokens, { timeout: WIDGET_TIMEOUT }).toEqual([TEST_TOKEN, TEST_TOKEN]);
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
  await fakeTurnstile(page);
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

/** Sets what the stand-in widget answers from its next run on. */
async function setFakeAnswer(page: Page, answer: FakeAnswer): Promise<void> {
  await (
    await fakeState(page)
  ).evaluate((fake, next) => {
    if (fake) fake.answer = next;
  }, answer);
}

test('/demo gives up on a security check that stays silent, and "Try again" runs it again', async ({ page }) => {
  await page.clock.install();
  const tokens = await refuseStarts(page, 503, 'demo_capacity');
  await fakeTurnstile(page, 'silence');
  await page.goto('/demo');
  await expectFirstFakeRun(page);

  await page.clock.fastForward('00:31');

  await expect(page.getByRole('alert')).toContainText('The security check could not load.');
  expect(tokens).toEqual([]);

  // The retry resets the widget already on the page, and that run has the same limit.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => fakeRuns(page)).toBe(2);
  await page.clock.fastForward('00:31');
  await expect(page.getByRole('alert')).toContainText('The security check could not load.');
  expect(tokens).toEqual([]);

  await setFakeAnswer(page, 'token');
  await page.getByRole('button', { name: 'Try again' }).click();

  await expect(page.getByRole('alert')).toContainText('The demo is full right now.');
  expect(tokens).toEqual([TEST_TOKEN]);
});

test('/demo gives up waiting for the security check script, and "Try again" waits for it again', async ({ page }) => {
  await page.clock.install();
  const tokens = await refuseStarts(page, 503, 'demo_capacity');
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('https://challenges.cloudflare.com/**', async (route) => {
    await held;
    await route.fulfill({ contentType: 'text/javascript', body: fakeTurnstileScript('token') });
  });
  const asked = page.waitForRequest('https://challenges.cloudflare.com/**');
  await page.goto('/demo');
  await asked;

  await page.clock.fastForward('00:31');

  await expect(page.getByRole('alert')).toContainText('The security check could not load.');
  expect(tokens).toEqual([]);

  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Preparing your demo...' })).toBeVisible();
  release();

  await expect(page.getByRole('alert')).toContainText('The demo is full right now.');
  expect(tokens).toEqual([TEST_TOKEN]);
});

test('/demo waits for as long as the visitor takes to solve a challenge', async ({ page }) => {
  await page.clock.install();
  const tokens = await refuseStarts(page, 503, 'demo_capacity');
  await fakeTurnstile(page, 'interaction');
  await page.goto('/demo');
  await expectFirstFakeRun(page);

  await page.clock.fastForward('05:00');
  await (
    await fakeState(page)
  ).evaluate((fake, token) => {
    fake?.options['after-interactive-callback']();
    fake?.options.callback(token);
  }, TEST_TOKEN);

  await expect(page.getByRole('alert')).toContainText('The demo is full right now.');
  expect(tokens).toEqual([TEST_TOKEN]);
});

test('/demo gives up on a challenge that closes and gives no answer', async ({ page }) => {
  await page.clock.install();
  const tokens = await refuseStarts(page, 503, 'demo_capacity');
  await fakeTurnstile(page, 'interaction');
  await page.goto('/demo');
  await expectFirstFakeRun(page);

  await page.clock.fastForward('05:00');
  await (await fakeState(page)).evaluate((fake) => fake?.options['after-interactive-callback']());
  await page.clock.fastForward('00:31');

  await expect(page.getByRole('alert')).toContainText('The security check could not load.');
  expect(tokens).toEqual([]);
});

test('/demo moves focus to the failure heading when a retry fails again', async ({ page }) => {
  await page.route('**/api/demo', (route) => route.fulfill({ status: 503, json: { error: 'demo_capacity' } }));
  await fakeTurnstile(page);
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
  await expect.poll(() => sent, { timeout: WIDGET_TIMEOUT }).toBe(true);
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
