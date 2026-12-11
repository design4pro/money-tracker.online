import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// PR titles and commit subjects are data, not Markdown directives/mentions.
const plain = (text) => text.replace(/[`<>@]/g, '').slice(0, 300);

export function releaseBody(repo, commits, runUrl, sitePrs = []) {
  const lines = [
    '## Release: develop → main',
    '',
    `Staging deploy: ${runUrl}`,
    '',
    'Merge with a merge commit, only when the required checks and the staging deploy of this head are green. Production deploys through environment `production`.',
    '',
  ];
  if (sitePrs.length) {
    lines.push('## Site content to update after this release', '');
    for (const p of sitePrs)
      lines.push(`- [#${p.number}](https://github.com/${repo}/pull/${p.number}) ${plain(p.title)}`);
    lines.push('');
  }
  lines.push('## Commits since main', '');
  for (const c of commits) {
    const subject = plain(c.commit.message.split('\n')[0]);
    const line = `- [${c.sha.slice(0, 7)}](https://github.com/${repo}/commit/${c.sha}) ${subject}`;
    if (lines.join('\n').length + line.length > 50000) {
      lines.push(`- Further commits: https://github.com/${repo}/compare/main...develop`);
      break;
    }
    lines.push(line);
  }
  return lines.join('\n') + '\n';
}

/** PRs labelled `site-content` whose merge commit is among the unreleased commits. */
async function siteContentPrs(api, base, commits) {
  const unreleased = new Set(commits.map((c) => c.sha));
  const found = [];
  for (let page = 1; ; page++) {
    const items = await api('GET', `${base}/issues?labels=site-content&state=closed&per_page=100&page=${page}`);
    for (const item of items) {
      if (!item.pull_request?.merged_at) continue;
      const { merge_commit_sha } = await api('GET', `${base}/pulls/${item.number}`);
      if (unreleased.has(merge_commit_sha)) found.push(item);
    }
    if (items.length < 100) return found;
  }
}

/** API is injected so idempotence and races can be tested offline. No checkout/artifacts are evaluated. */
export async function syncRelease({ repo, run, api }) {
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
    run.head_branch !== 'develop' ||
    run.event !== 'push' ||
    run.conclusion !== 'success' ||
    run.head_repository?.full_name !== repo ||
    !/^[0-9a-f]{40}$/.test(run.head_sha) ||
    run.html_url !== `https://github.com/${repo}/actions/runs/${run.id}`
  ) {
    throw new Error('Refusing a non-successful/non-develop/foreign staging run.');
  }
  const base = `/repos/${repo}`;
  const head = await api('GET', `${base}/git/ref/heads/develop`);
  if (head.object.sha !== run.head_sha) return 'Skipped: a newer develop head is not this staging run.';
  const commits = [];
  for (let page = 1; ; page++) {
    const comparison = await api('GET', `${base}/compare/main...${run.head_sha}?per_page=100&page=${page}`);
    commits.push(...comparison.commits);
    if (comparison.commits.length < 100) break;
  }
  if (!commits.length) return 'No commits ahead of main.';
  const title = 'Release: develop → main';
  const sitePrs = await siteContentPrs(api, base, commits);
  const body = releaseBody(repo, commits, run.html_url, sitePrs) + `\nStaging-tested head: ${run.head_sha}\n`;
  const open = () => api('GET', `${base}/pulls?state=open&base=main&head=${repo.split('/')[0]}:develop&per_page=100`);
  const update = async (prs) => {
    if (prs.length !== 1)
      throw new Error(`Expected one release PR, found ${prs.length}; inspect without creating duplicates.`);
    const pr = prs[0];
    if ((await api('GET', `${base}/git/ref/heads/develop`)).object.sha !== run.head_sha)
      return 'Skipped: develop moved.';
    if (pr.head.repo.full_name !== repo || pr.head.ref !== 'develop' || pr.base.ref !== 'main') {
      throw new Error('Refusing to update a foreign release PR.');
    }
    if (pr.body !== body || pr.title !== title) await api('PATCH', `${base}/pulls/${pr.number}`, { title, body });
    return `Release PR: ${pr.html_url}`;
  };
  const prs = await open();
  if (prs.length) return update(prs);
  // Recheck after pagination/API calls. Never knowingly publish a moving, not-yet-deployed head.
  if ((await api('GET', `${base}/git/ref/heads/develop`)).object.sha !== run.head_sha) return 'Skipped: develop moved.';
  try {
    const created = await api('POST', `${base}/pulls`, { title, body, head: 'develop', base: 'main' });
    return `Release PR: ${created.html_url}`;
  } catch (error) {
    if (error.status === 422) {
      const raced = await open();
      if (raced.length) return update(raced);
    }
    if ([403, 422].includes(error.status)) {
      throw new Error(
        'Release PR creation forbidden or rejected. Enable Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests; verify develop/main exist and repository policy permits GITHUB_TOKEN PR creation.',
        { cause: error },
      );
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    const api = async (method, endpoint, data) => {
      const response = await fetch(`https://api.github.com${endpoint}`, {
        method,
        headers: {
          Authorization: `Bearer ${process.env.GH_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      if (!response.ok) {
        const error = new Error(`GitHub API ${method} ${endpoint}: HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      return response.json();
    };
    console.log(await syncRelease({ repo: process.env.GITHUB_REPOSITORY, run: event.workflow_run, api }));
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
