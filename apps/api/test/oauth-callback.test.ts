import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index';
import { ORIGIN, resetDatabase, signUp } from './helpers';

const API = 'https://api.example.com';
const GITHUB_ENV = { ...env, GITHUB_CLIENT_ID: 'test-id', GITHUB_CLIENT_SECRET: 'test-secret' };

const call = async (path: string, init: { body?: unknown; cookie?: string } = {}) =>
  worker.fetch(
    new Request(`${API}/api/auth${path}`, {
      method: init.body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        origin: ORIGIN,
        ...(init.cookie ? { cookie: init.cookie } : {}),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    }),
    GITHUB_ENV as never,
    createExecutionContext(),
  );

const cookiesOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

/** Starts a GitHub flow and returns what the browser brings back to the callback. */
async function startFlow(path: '/sign-in/social' | '/link-social', body: object, session?: string) {
  const started = await call(path, { body: { provider: 'github', ...body }, cookie: session });
  const { url } = await started.json<{ url: string }>();
  const cookie = [session, cookiesOf(started)].filter(Boolean).join('; ');
  return { path: `/callback/github?code=test-code&state=${new URL(url).searchParams.get('state')}`, cookie };
}

const githubAnswers = async (input: RequestInfo | URL) => {
  const { pathname } = new URL(input instanceof Request ? input.url : input);
  if (pathname === '/login/oauth/access_token') {
    return Response.json({ access_token: 'test-token', token_type: 'bearer' });
  }
  if (pathname === '/user') return Response.json({ id: 1, login: 'ada', name: 'Ada', email: 'ada@example.com' });
  if (pathname === '/user/emails') return Response.json([{ email: 'ada@example.com', primary: true, verified: true }]);
  throw new Error(`unexpected request to ${pathname}`);
};

/** A provider that takes the request and never answers. `asked` resolves when the request arrives. */
function silentGitHub() {
  let arrived!: () => void;
  const asked = new Promise<void>((resolve) => (arrived = resolve));
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    arrived();
    return new Promise<Response>(() => {});
  });
  return { asked };
}

/** The response, if there is one by now. */
function watch(pending: Promise<Response>) {
  const seen: { response?: Response } = {};
  void pending.then((response) => (seen.response = response));
  return seen;
}

beforeEach(resetDatabase);
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('OAuth callback with a provider that never answers', () => {
  it('sends a sign-in to /login with provider_timeout after 10 seconds', async () => {
    const flow = await startFlow('/sign-in/social', { callbackURL: '/accounts' });
    const { asked } = silentGitHub();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const pending = call(flow.path, { cookie: flow.cookie });
    const seen = watch(pending);
    await asked;
    await vi.advanceTimersByTimeAsync(9_999);
    expect(seen.response).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    const res = await pending;
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${API}/login?error=provider_timeout&provider=github`);
  });

  it('sends a connect back to the error URL of the flow', async () => {
    const { cookie } = await signUp('ada@example.com');
    const flow = await startFlow(
      '/link-social',
      { callbackURL: '/settings/sign-in', errorCallbackURL: '/settings/sign-in' },
      cookie,
    );
    const { asked } = silentGitHub();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const pending = call(flow.path, { cookie: flow.cookie });
    await asked;
    await vi.advanceTimersByTimeAsync(10_000);

    const res = await pending;
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${API}/settings/sign-in?error=provider_timeout&provider=github`);
  });
});

describe('OAuth callback with a provider that answers in time', () => {
  it('passes the response through with its status, headers, cookies and body', async () => {
    const flow = await startFlow('/sign-in/social', { callbackURL: '/accounts' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(githubAnswers);

    const res = await call(flow.path, { cookie: flow.cookie });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/accounts');
    expect(cookiesOf(res)).toMatch(/session_token=[^;]+/);
    expect(await res.text()).toBe('');
  });
});

describe('OAuth callback with a provider that fails', () => {
  it.each([
    ['refuses the code', async () => Response.json({ error: 'bad_verification_code' }, { status: 400 })],
    ['cannot be reached', async () => Promise.reject(new TypeError('network error'))],
  ])("answers at once with Better Auth's own error when it %s", async (_case, provider) => {
    const flow = await startFlow('/sign-in/social', { callbackURL: '/accounts', errorCallbackURL: '/login' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(provider);

    const res = await call(flow.path, { cookie: flow.cookie });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^\/login\?error=(?!provider_timeout)/);
    expect(cookiesOf(res)).not.toMatch(/session_token=[^;]+/);
  });
});

describe('auth requests other than the callback', () => {
  it('have no deadline, even while they wait on the provider', async () => {
    const flow = await startFlow('/sign-in/social', { callbackURL: '/accounts' });
    const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(githubAnswers);
    const session = cookiesOf(await call(flow.path, { cookie: flow.cookie }));
    const accounts = await call('/list-accounts', { cookie: session });
    const [github] = await accounts.json<{ id: string }[]>();

    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    let arrived!: () => void;
    const asked = new Promise<void>((resolve) => (arrived = resolve));
    provider.mockImplementation(async (input) => {
      arrived();
      await held;
      return githubAnswers(input);
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const pending = call(`/account-info?accountId=${github!.id}`, { cookie: session });
    const seen = watch(pending);
    await asked;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(seen.response).toBeUndefined();

    answer();
    expect((await pending).status).toBe(200);
  });
});
