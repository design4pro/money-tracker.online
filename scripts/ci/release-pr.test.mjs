import assert from 'node:assert/strict';
import { test } from 'node:test';

import { releaseBody, syncRelease } from '../../.github/scripts/release-pr.mjs';
const repo = 'design4pro/money-tracker.online';
const sha = 'a'.repeat(40);
const run = {
  id: 1,
  head_branch: 'develop',
  head_sha: sha,
  event: 'push',
  conclusion: 'success',
  head_repository: { full_name: repo },
  html_url: `https://github.com/${repo}/actions/runs/1`,
};
const commits = [{ sha, commit: { message: 'Fix `x` @name <markup>\nbody' } }];
const pr = {
  number: 5,
  html_url: 'https://github.com/a/b/pull/5',
  head: { ref: 'develop', repo: { full_name: repo } },
  base: { ref: 'main' },
  title: 'old',
  body: 'old',
};

function fixture({ prs = [], head = sha, deny = false, race = false, empty = false, labelled = [] } = {}) {
  const writes = [];
  let reads = 0;
  return {
    writes,
    api: async (method, path, data) => {
      if (method === 'GET') {
        if (path.includes('/git/ref/')) return { object: { sha: head } };
        if (path.includes('/compare/')) return { commits: empty ? [] : commits };
        if (path.includes('/pulls?')) return race && reads++ ? [pr] : prs;
        if (path.includes('/issues?')) {
          assert.match(path, /labels=site-content&state=closed/);
          return labelled.map(({ number, title, mergedAt = '2026-01-01T00:00:00Z', issue }) => ({
            number,
            title,
            ...(issue ? {} : { pull_request: { merged_at: mergedAt } }),
          }));
        }
        const single = path.match(/\/pulls\/(\d+)$/);
        if (single) return { merge_commit_sha: labelled.find((x) => x.number === Number(single[1])).mergeSha };
      }
      if (method === 'POST' && (deny || race)) throw Object.assign(new Error('refused'), { status: deny ? 403 : 422 });
      writes.push({ method, data });
      return { ...pr, ...data };
    },
  };
}
test('body contains commits, run evidence, owner gate and no mention/HTML directives', () => {
  const body = releaseBody(repo, commits, run.html_url);
  assert.match(body, /Commits since main/);
  assert.ok(body.includes(run.html_url));
  assert.ok(body.includes(`/commit/${sha}`));
  assert.doesNotMatch(body, /@name|<markup>|`x`/);
  assert.match(body, /Merge with a merge commit/);
});
test('create once, update one, unchanged is a no-op; duplicate and foreign PRs rejected', async () => {
  const first = fixture();
  await syncRelease({ repo, run, api: first.api });
  assert.deepEqual(
    first.writes.map((x) => x.method),
    ['POST'],
  );
  const next = fixture({ prs: [pr] });
  await syncRelease({ repo, run, api: next.api });
  assert.deepEqual(
    next.writes.map((x) => x.method),
    ['PATCH'],
  );
  const unchanged = fixture({ prs: [{ ...pr, ...next.writes[0].data }] });
  await syncRelease({ repo, run, api: unchanged.api });
  assert.equal(unchanged.writes.length, 0);
  await assert.rejects(syncRelease({ repo, run, api: fixture({ prs: [pr, pr] }).api }), /Expected one/);
  await assert.rejects(
    syncRelease({ repo, run, api: fixture({ prs: [{ ...pr, head: { ...pr.head, ref: 'foreign' } }] }).api }),
    /foreign/,
  );
});
test('stale/failed/foreign runs and empty comparisons never create; race updates rather than duplicates', async () => {
  for (const options of [{ head: 'b'.repeat(40) }, { empty: true }]) {
    const f = fixture(options);
    await syncRelease({ repo, run, api: f.api });
    assert.equal(f.writes.length, 0);
  }
  await assert.rejects(syncRelease({ repo, run: { ...run, conclusion: 'failure' }, api: fixture().api }), /Refusing/);
  const f = fixture({ race: true });
  await syncRelease({ repo, run, api: f.api });
  assert.deepEqual(
    f.writes.map((x) => x.method),
    ['PATCH'],
  );
});
test('forbidden creation explains the repository setting', async () => {
  await assert.rejects(
    syncRelease({ repo, run, api: fixture({ deny: true }).api }),
    /Allow GitHub Actions to create and approve/,
  );
});
test('release body lists the site-content PRs merged since main', async () => {
  const f = fixture({
    labelled: [
      { number: 12, title: 'Rename the `demo` section @name <b>', mergeSha: sha },
      { number: 7, title: 'Already released', mergeSha: 'b'.repeat(40) },
      { number: 13, title: 'Closed without merging', mergedAt: null, mergeSha: sha },
      { number: 14, title: 'A labelled issue', issue: true },
    ],
  });
  await syncRelease({ repo, run, api: f.api });
  const { body } = f.writes[0].data;
  const section = body.split('## Site content to update after this release\n\n')[1].split('\n## ')[0];
  assert.equal(section, `- [#12](https://github.com/${repo}/pull/12) Rename the demo section name b\n`);
});
test('release body has no site content section without such PRs', async () => {
  const f = fixture({ labelled: [{ number: 7, title: 'Already released', mergeSha: 'b'.repeat(40) }] });
  await syncRelease({ repo, run, api: f.api });
  assert.doesNotMatch(f.writes[0].data.body, /Site content/);
});
