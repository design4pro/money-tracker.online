import { expect, type Locator, type Page, type Request } from '@playwright/test';

const HYDRATION_TIMEOUT = 20_000;

export const PASSWORD = 'correct horse battery';

/** Each test gets its own user, so tests are independent and can run in parallel against one database. */
export function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/**
 * Switches the login form to sign-up. The page is server-rendered, so a click before hydration is lost;
 * retrying until the extra field appears waits for the handler without a fixed sleep.
 */
export async function openSignUp(page: Page): Promise<void> {
  await expect(async () => {
    await page.getByRole('button', { name: 'No account yet? Create one' }).click();
    await expect(page.getByLabel('Name')).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/**
 * Collects console messages and uncaught page errors about hydration, which would mean the server and the browser
 * rendered differently. React reports a text mismatch ("Hydration failed ...") as a page error, not on the console.
 */
export function watchHydration(page: Page): string[] {
  const messages: string[] = [];
  page.on('console', (message) => {
    if (/hydrat/i.test(message.text())) messages.push(message.text());
  });
  page.on('pageerror', (error) => {
    if (/hydrat/i.test(error.message)) messages.push(error.message);
  });
  return messages;
}

/**
 * Opens a page and waits until React has hydrated it, so typed input and submits reach the handlers. `goto` returns
 * at the load event, but the router fetches the page's modules after it (about 280 requests on `/settings/data` under
 * `vite dev`) and hydrates only once all of them are in, so the wait covers that loading too. A failure says how far
 * the page got.
 *
 * The wait has its own budget instead of the 5 s default of `expect`: the first page a cold `vite dev` serves
 * transforms its modules on demand, which took 2.3 s for the whole first test on an idle machine and 5.4 s with the
 * CPUs oversubscribed three times over, and a loaded machine slows it further. 20 s is four times the loaded
 * figure and stays under the 30 s test timeout, so a page that really stalls still fails here with the report below.
 */
export async function gotoHydrated(page: Page, path: string): Promise<void> {
  const requests = trackRequests(page);
  try {
    await page.goto(path);
    requests.markLoaded();
    try {
      await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true', { timeout: HYDRATION_TIMEOUT });
    } catch (error) {
      throw new Error(`${path} did not hydrate: ${await loadReport(page)}; ${requests.report()}`, { cause: error });
    }
  } finally {
    requests.stop();
  }
}

/**
 * Follows the page's requests from the test process, which has no cap on how many it sees. `report` counts the
 * requests started after `goto` returned, says when the last of them finished, and names the ones still pending. A
 * last finish long before the timeout with a request pending means the page stopped loading on that request; one
 * close to the timeout means it was still loading.
 */
function trackRequests(page: Page) {
  const pending = new Set<Request>();
  const afterLoad = new Set<Request>();
  let loadedAt = Infinity;
  let finished = 0;
  let failed = 0;
  let lastEnd: number | undefined;
  const onRequest = (request: Request) => {
    pending.add(request);
    if (performance.now() >= loadedAt) afterLoad.add(request);
  };
  const onEnd = (outcome: 'finished' | 'failed') => (request: Request) => {
    pending.delete(request);
    if (!afterLoad.has(request)) return;
    if (outcome === 'finished') finished += 1;
    else failed += 1;
    lastEnd = performance.now();
  };
  const onFinished = onEnd('finished');
  const onFailed = onEnd('failed');
  page.on('request', onRequest);
  page.on('requestfinished', onFinished);
  page.on('requestfailed', onFailed);
  return {
    markLoaded() {
      loadedAt = performance.now();
    },
    report(): string {
      const since = (time: number) => `${Math.round(time - loadedAt)} ms`;
      const names = [...pending].map((request) => new URL(request.url()).pathname);
      return [
        `${since(performance.now())} since goto returned`,
        `${afterLoad.size} requests started after it`,
        `of those ${finished} finished, the last ${lastEnd === undefined ? 'never' : `${since(lastEnd)} after it`}`,
        `${failed} failed`,
        `${names.length} pending in all${names.length ? `: ${names.slice(0, 3).join(' ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}` : ''}`,
      ].join(', ');
    },
    stop() {
      page.off('request', onRequest);
      page.off('requestfinished', onFinished);
      page.off('requestfailed', onFailed);
    },
  };
}

/**
 * The current document's URL, how it was reached (a `reload` means something reloaded it after `goto`) and the time
 * since its load event, or that it has not reached that event.
 */
async function loadReport(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const loadEnd = navigation?.loadEventEnd ?? 0;
      return [
        `url ${location.pathname}${location.search}`,
        `navigation ${navigation?.type ?? 'unknown'}`,
        loadEnd > 0 ? `${Math.round(performance.now() - loadEnd)} ms since load` : 'load not reached',
      ].join(', ');
    })
    .catch((reason: unknown) => `no report (${String(reason)})`);
}

export async function signUp(page: Page, email = uniqueEmail()): Promise<string> {
  await page.goto('/login');
  await openSignUp(page);
  await page.getByLabel('Name').fill('E2E User');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
  // The URL changes before the new page renders; wait for it so input is not typed into the login form.
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  return email;
}

type PageName =
  | 'Dashboard'
  | 'Accounts'
  | 'Transactions'
  | 'Budget'
  | 'Goals'
  | 'Trackers'
  | 'Recurring'
  | 'Analytics'
  | 'Settings'
  | 'Categories'
  | 'Tags'
  | 'Payees'
  | 'Import and export'
  | 'Sign-in';

const PLANNING_PAGES: PageName[] = ['Budget', 'Goals', 'Trackers', 'Recurring'];
const SETTINGS_PAGES: PageName[] = ['Categories', 'Tags', 'Payees', 'Import and export', 'Sign-in'];

/**
 * Reaches a page the way a user does and waits for its heading: Budget, Goals and Recurring through Planning in
 * the main navigation (opened first when closed), Settings through the user navigation, and its sub-pages through
 * Settings' own navigation. A client-side navigation keeps showing the old page until its loader finishes, so
 * typing right after the click could land in the old page's form.
 */
export async function navigateTo(page: Page, name: PageName) {
  const main = page.getByRole('navigation', { name: 'Main' });
  if (PLANNING_PAGES.includes(name)) {
    const planning = main.getByRole('button', { name: 'Planning' });
    // A click before hydration is lost, so it is retried until the section is open.
    await expect(async () => {
      if ((await planning.getAttribute('aria-expanded')) !== 'true') await planning.click();
      await expect(planning).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 });
    }).toPass();
    await main.getByRole('link', { name, exact: true }).click();
  } else if (name === 'Settings' || SETTINGS_PAGES.includes(name)) {
    await page.getByRole('navigation', { name: 'User' }).getByRole('link', { name: 'Settings' }).click();
    if (name !== 'Settings') {
      await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name, exact: true }).click();
    }
  } else {
    await main.getByRole('link', { name, exact: true }).click();
  }
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/**
 * Clicks a control that opens a dialog and returns the dialog. A click before hydration is lost, so the click is
 * retried until the dialog shows.
 */
export async function openDialog(page: Page, opener: Locator, name: string): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name });
  await expect(async () => {
    if (!(await dialog.isVisible())) await opener.click();
    await expect(dialog).toBeVisible({ timeout: 1_000 });
  }).toPass();
  return dialog;
}

/**
 * Signs out through the account menu in the sidebar footer, as a user does, and waits for the login page. A click
 * before hydration is lost, so the menu is opened again until it shows.
 */
export async function signOut(page: Page): Promise<void> {
  const trigger = page.getByRole('navigation', { name: 'User' }).getByRole('button', { name: /account menu$/i });
  const item = page.getByRole('menuitem', { name: 'Sign out' });
  await expect(async () => {
    if (!(await item.isVisible())) await trigger.click();
    await expect(item).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await item.click();
  await expect(page).toHaveURL(/\/login/);
}

/** Adds an account through the "Add account" dialog on the Accounts page and waits for its row. */
export async function addAccount(page: Page, name: string, openingBalance: string): Promise<void> {
  const dialog = await openDialog(page, page.getByRole('button', { name: 'Add account' }), 'Add account');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel('Opening balance').fill(openingBalance);
  await dialog.getByRole('button', { name: 'Add account' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
}

/** Opens the "New transaction" dialog from the header link, as a user does from any page. */
export async function openNewTransaction(page: Page): Promise<Locator> {
  return openDialog(page, page.getByRole('button', { name: 'New transaction' }), 'New transaction');
}

/** Adds a transaction through the "New transaction" dialog. Fields left out keep the form's defaults. */
export async function addTransaction(
  page: Page,
  tx: {
    amount: string;
    note?: string;
    account?: string;
    type?: 'Expense' | 'Income';
    date?: string;
    category?: string;
    payee?: string;
    tags?: string[];
  },
): Promise<void> {
  const dialog = await openNewTransaction(page);
  if (tx.account) await dialog.getByLabel('Account', { exact: true }).selectOption({ label: tx.account });
  if (tx.type) await dialog.getByLabel('Type', { exact: true }).selectOption({ label: tx.type });
  await dialog.getByLabel('Amount', { exact: true }).fill(tx.amount);
  if (tx.date) await dialog.getByLabel('Date', { exact: true }).fill(tx.date);
  if (tx.category) await dialog.getByLabel('Category', { exact: true }).selectOption({ label: tx.category });
  if (tx.note) await dialog.getByLabel('Note', { exact: true }).fill(tx.note);
  if (tx.payee) await dialog.getByLabel('Payee', { exact: true }).selectOption({ label: tx.payee });
  for (const tag of tx.tags ?? []) await dialog.getByRole('checkbox', { name: tag, exact: true }).check();
  await submitTransaction(dialog);
}

/** Opens the "Filters" dialog on the Transactions page. The button's name ends with the count of active filters. */
export async function openFilters(page: Page): Promise<Locator> {
  return openDialog(page, page.getByRole('button', { name: /^Filters/ }), 'Filter transactions');
}

/**
 * Picks an item from a row's "…" menu. `name` completes the menu button's name, e.g. "account Wallet" for
 * "More actions for account Wallet". The first matching row is used, which matters for the two legs of a transfer.
 * The list reloads after every change, which closes an open menu, so the whole sequence is retried until the item
 * has been picked.
 */
export async function rowAction(page: Page, name: string, item: string): Promise<void> {
  await expect(async () => {
    await page
      .getByRole('button', { name: `More actions for ${name}` })
      .first()
      .click({ timeout: 2_000 });
    await page.getByRole('menuitem', { name: item, exact: true }).click({ timeout: 2_000 });
  }).toPass();
}

/**
 * Presses `key` until `target` has focus, and fails if it never gets there. After each press it waits for focus to
 * leave the element that had it, because a Radix menu moves focus in a timer after the keydown, so focus read right
 * after `keyboard.press` can still be on the previous item.
 */
export async function pressUntilFocused(page: Page, key: string, target: Locator): Promise<void> {
  for (let i = 0; i < 8; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    const before = await page.evaluateHandle(() => document.activeElement);
    await page.keyboard.press(key);
    await page.waitForFunction((el) => document.activeElement !== el, before);
    await before.dispose();
  }
  await expect(target).toBeFocused();
}

/** Submits the open "New transaction" dialog and waits for it to close. */
export async function submitTransaction(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: 'Add transaction' }).click();
  await expect(dialog).toBeHidden();
}

/**
 * What Budget's Assigned field holds (its value, which Set saves and a screen reader reads) and what it shows: the
 * resting figure laid over the field while the field's own text is transparent, otherwise the text itself.
 */
export async function assignedShownAndHeld(field: Locator): Promise<{ held: string; shown: string }> {
  return field.evaluate((input: HTMLInputElement) => {
    const transparent = ['transparent', 'rgba(0, 0, 0, 0)'].includes(getComputedStyle(input).color);
    const figure = input.nextElementSibling?.textContent ?? '';
    return { held: input.value, shown: transparent ? figure : input.value };
  });
}

/** Records every write request (not GET) the page sends to `/api/transactions*`, as `METHOD path`. */
export function trackTransactionWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() !== 'GET' && pathname.startsWith('/api/transactions')) {
      writes.push(`${request.method()} ${pathname}`);
    }
  });
  return writes;
}

/**
 * Gives the page a platform authenticator like Touch ID, which holds passkeys and always verifies its user, through
 * Chromium's virtual authenticator. A page's credentials stay with it until it closes.
 */
export async function addVirtualAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Adds a passkey on the Sign-in page and waits for its row. */
export async function addPasskey(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Add passkey' }).click();
  await expect(page.getByRole('list', { name: 'Passkeys' }).getByRole('listitem')).toHaveCount(1);
}
