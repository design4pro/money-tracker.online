/** Above this many stars the section also shows stars, forks and contributors; below it they would read as a weakness. */
export const COMMUNITY_STAR_THRESHOLD = 25;

export interface RepoFigures {
  /** ISO 8601 date of the latest commit on the default branch. */
  lastCommitDate: string;
  commitCount: number;
  /** Present only above `COMMUNITY_STAR_THRESHOLD` stars; `contributors` is missing when that request failed. */
  community?: { stars: number; forks: number; contributors?: number };
}

export interface RepoFiguresOptions {
  fetch?: typeof fetch;
  /** Optional GitHub token; raises the rate limit in CI. */
  token?: string;
  timeoutMs?: number;
}

const API = 'https://api.github.com';

/**
 * Reads public figures for `repo` ("owner/name") from the GitHub API at build time. Returns null on any failure or
 * slow answer, so a build never depends on GitHub being reachable.
 */
export async function getRepoFigures(repo: string, options: RepoFiguresOptions = {}): Promise<RepoFigures | null> {
  const { fetch: doFetch = fetch, token, timeoutMs = 5000 } = options;
  const signal = AbortSignal.timeout(timeoutMs);
  const headers: Record<string, string> = { accept: 'application/vnd.github+json', 'user-agent': 'money-tracker-site' };
  if (token) headers.authorization = `Bearer ${token}`;

  const get = (path: string) => doFetch(`${API}/repos/${repo}${path}`, { headers, signal });

  try {
    const [repoRes, commitsRes] = await Promise.all([get(''), get('/commits?per_page=1')]);
    if (!repoRes.ok || !commitsRes.ok) return null;

    const repoBody: unknown = await repoRes.json();
    const commits: unknown = await commitsRes.json();
    const stars = numberField(repoBody, 'stargazers_count');
    const forks = numberField(repoBody, 'forks_count');
    const lastCommitDate = firstCommitDate(commits);
    if (stars === null || forks === null || lastCommitDate === null) return null;

    const figures: RepoFigures = { lastCommitDate, commitCount: countFromPages(commitsRes, 1) };
    if (stars > COMMUNITY_STAR_THRESHOLD) {
      figures.community = { stars, forks };
      const contributors = await contributorCount(get);
      if (contributors !== null) figures.community.contributors = contributors;
    }
    return figures;
  } catch {
    return null;
  }
}

async function contributorCount(get: (path: string) => Promise<Response>): Promise<number | null> {
  try {
    const res = await get('/contributors?per_page=1&anon=true');
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return countFromPages(res, Array.isArray(body) ? body.length : 0);
  } catch {
    return null;
  }
}

function numberField(value: unknown, key: string): number | null {
  const field = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  return typeof field === 'number' ? field : null;
}

function firstCommitDate(commits: unknown): string | null {
  const first: unknown = Array.isArray(commits) ? commits[0] : undefined;
  const commit = typeof first === 'object' && first !== null ? (first as { commit?: unknown }).commit : undefined;
  const committer =
    typeof commit === 'object' && commit !== null ? (commit as { committer?: unknown }).committer : undefined;
  const date = typeof committer === 'object' && committer !== null ? (committer as { date?: unknown }).date : undefined;
  return typeof date === 'string' ? date : null;
}

/** With `per_page=1` the number of the last page is the item count; without a Link header it is the page length. */
function countFromPages(res: Response, pageLength: number): number {
  const last = res.headers.get('link')?.match(/[?&]page=(\d+)[^>]*>;\s*rel="last"/);
  return last ? Number(last[1]) : pageLength;
}
