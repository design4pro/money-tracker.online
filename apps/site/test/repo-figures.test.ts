import { describe, expect, it } from 'vitest';
import { getRepoFigures } from '~/lib/repo-figures';

const REPO = 'owner/name';

type Routes = Record<string, { body: unknown; link?: string; status?: number }>;

/** A fetch double that answers by URL path and records the requests it saw. */
function fakeFetch(routes: Routes) {
  const seen: { url: string; headers: Headers }[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    seen.push({ url: url.toString(), headers: new Headers(init?.headers) });
    const route = routes[url.pathname];
    if (!route) return new Response('not found', { status: 404 });
    const headers = new Headers({ 'content-type': 'application/json' });
    if (route.link) headers.set('link', route.link);
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200, headers });
  };
  return { fetch, seen };
}

const lastPage = (path: string, page: number) =>
  `<https://api.github.com${path}?per_page=1&page=2>; rel="next", <https://api.github.com${path}?per_page=1&page=${page}>; rel="last"`;

function routes(stars: number): Routes {
  return {
    [`/repos/${REPO}`]: { body: { stargazers_count: stars, forks_count: 3 } },
    [`/repos/${REPO}/commits`]: {
      body: [{ commit: { committer: { date: '2026-11-30T12:00:00Z' } } }],
      link: lastPage(`/repos/${REPO}/commits`, 412),
    },
    [`/repos/${REPO}/contributors`]: { body: [{ id: 1 }], link: lastPage(`/repos/${REPO}/contributors`, 7) },
  };
}

describe('getRepoFigures', () => {
  it('returns the last commit date and the commit count at 25 stars, without community figures', async () => {
    const { fetch } = fakeFetch(routes(25));
    expect(await getRepoFigures(REPO, { fetch })).toEqual({ lastCommitDate: '2026-11-30T12:00:00Z', commitCount: 412 });
  });

  it('adds stars, forks and contributors above 25 stars', async () => {
    const { fetch } = fakeFetch(routes(26));
    expect(await getRepoFigures(REPO, { fetch })).toEqual({
      lastCommitDate: '2026-11-30T12:00:00Z',
      commitCount: 412,
      community: { stars: 26, forks: 3, contributors: 7 },
    });
  });

  it('counts a single page of commits by its length when there is no Link header', async () => {
    const r = routes(0);
    r[`/repos/${REPO}/commits`] = { body: [{ commit: { committer: { date: '2026-01-02T00:00:00Z' } } }] };
    const { fetch } = fakeFetch(r);
    expect(await getRepoFigures(REPO, { fetch })).toEqual({ lastCommitDate: '2026-01-02T00:00:00Z', commitCount: 1 });
  });

  it('keeps the other figures when only the contributors request fails', async () => {
    const r = routes(100);
    r[`/repos/${REPO}/contributors`] = { body: {}, status: 500 };
    const { fetch } = fakeFetch(r);
    expect(await getRepoFigures(REPO, { fetch })).toEqual({
      lastCommitDate: '2026-11-30T12:00:00Z',
      commitCount: 412,
      community: { stars: 100, forks: 3 },
    });
  });

  it('returns null when GitHub answers with an error', async () => {
    const r = routes(0);
    r[`/repos/${REPO}`] = { body: { message: 'rate limited' }, status: 403 };
    const { fetch } = fakeFetch(r);
    expect(await getRepoFigures(REPO, { fetch })).toBeNull();
  });

  it('returns null when the network fails', async () => {
    const fetch = async () => {
      throw new TypeError('fetch failed');
    };
    expect(await getRepoFigures(REPO, { fetch })).toBeNull();
  });

  it('returns null when the response is not the expected shape', async () => {
    const r = routes(0);
    r[`/repos/${REPO}/commits`] = { body: [] };
    const { fetch } = fakeFetch(r);
    expect(await getRepoFigures(REPO, { fetch })).toBeNull();
  });

  it('gives up on a slow response after the timeout', async () => {
    const fetch = (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    expect(await getRepoFigures(REPO, { fetch, timeoutMs: 20 })).toBeNull();
  });

  it('sends the token only when one is given', async () => {
    const withToken = fakeFetch(routes(0));
    await getRepoFigures(REPO, { fetch: withToken.fetch, token: 'tkn' });
    expect(withToken.seen.every((r) => r.headers.get('authorization') === 'Bearer tkn')).toBe(true);

    const without = fakeFetch(routes(0));
    await getRepoFigures(REPO, { fetch: without.fetch });
    expect(without.seen.every((r) => r.headers.get('authorization') === null)).toBe(true);
  });
});
