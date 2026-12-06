import { getRepoFigures, type RepoFigures } from '~/lib/repo-figures';

let pending: Promise<RepoFigures | null> | undefined;

/**
 * Fetches the figures once per build (or dev server) run. `GITHUB_TOKEN` is optional; CI sets it to avoid the
 * unauthenticated rate limit.
 */
export function getRepoFiguresOnce(repo: string): Promise<RepoFigures | null> {
  pending ??= getRepoFigures(repo, { token: import.meta.env.GITHUB_TOKEN });
  return pending;
}
