import { describe, expect, it, vi } from 'vitest';
import { repoFiguresPlugin } from '~/lib/repo-figures-vite';

const answer = (url: string) =>
  url.includes('/commits')
    ? new Response(JSON.stringify([{ commit: { committer: { date: '2026-12-01T10:00:00Z' } } }]))
    : new Response(JSON.stringify({ stargazers_count: 3, forks_count: 1 }));

describe('repository figures in the build', () => {
  it('writes the figures into the module as a constant, without the token or a request', async () => {
    const fetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => answer(String(url)));
    const plugin = repoFiguresPlugin('owner/name', { fetch, token: 'build-only-token' });
    const id = plugin.resolveId('virtual:repo-figures');

    const code = await plugin.load(id!);

    expect(code).toBe('export const figures = {"lastCommitDate":"2026-12-01T10:00:00Z","commitCount":1};');
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: 'Bearer build-only-token' });
  });

  it('asks GitHub once however often the module is loaded, and writes null when it cannot answer', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 403 }));
    const plugin = repoFiguresPlugin('owner/name', { fetch });
    const id = plugin.resolveId('virtual:repo-figures')!;

    expect(await plugin.load(id)).toBe('export const figures = null;');
    expect(await plugin.load(id)).toBe('export const figures = null;');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('leaves other modules alone', async () => {
    const plugin = repoFiguresPlugin('owner/name');
    expect(plugin.resolveId('astro:content')).toBeUndefined();
    expect(await plugin.load('/src/pages/index.astro')).toBeUndefined();
  });
});
