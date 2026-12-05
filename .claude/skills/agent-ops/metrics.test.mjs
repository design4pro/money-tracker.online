// Tests for metrics.mjs: `node --test '.claude/skills/agent-ops/*.test.mjs'`. The parsers run on inline fixtures; the CLI runs
// against a fake `gh` on PATH and a throwaway git repo, so nothing touches the network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { parseRunRecord } from './ledger.mjs';
import {
  branchOk,
  classifyFailure,
  formatMd,
  jobBudget,
  parseMergeRisk,
  parseReviewMarker,
  parseTimeouts,
  summarize,
  timeoutFor,
} from './metrics.mjs';

const SHA = 'a'.repeat(40);
const job = (name, conclusion, failedStep, minutes = 2) => ({
  name,
  conclusion,
  databaseId: 1,
  startedAt: '2026-12-05T10:00:00Z',
  completedAt: new Date(Date.parse('2026-12-05T10:00:00Z') + minutes * 60000).toISOString(),
  steps: [
    { name: 'Set up job', conclusion: 'success' },
    ...(failedStep ? [{ name: failedStep, conclusion: 'failure' }] : []),
  ],
});

test('parseReviewMarker: present, missing, malformed', () => {
  assert.deepEqual(parseReviewMarker(`Body\n<!-- review-rounds: verifier=2 ui-critic=0 last=${SHA} -->\n`), {
    verifier: 2,
    uiCritic: 0,
    last: SHA,
  });
  assert.equal(parseReviewMarker('## What and why\nno marker'), null);
  assert.equal(parseReviewMarker(undefined), null);
  assert.deepEqual(parseReviewMarker('<!-- review-rounds: verifier=two ui-critic=0 last=abc1234 -->'), {
    malformed: true,
  });
  assert.deepEqual(parseReviewMarker('<!-- review-rounds: verifier=1 -->'), { malformed: true });
});

test('parseMergeRisk: the latest exact line by the gh user', () => {
  const c = (login, body) => ({ author: { login }, body });
  const comments = [
    c('agent', `<!-- merge-risk: medium warn=1 sha=${SHA} -->\n**Merge risk: medium**`),
    c('someone', `<!-- merge-risk: high warn=3 sha=${SHA} -->`),
    c('agent', `<!-- merge-risk: low warn=0 sha=${SHA} -->\r\n**Merge risk: low**`),
    c('agent', 'Re-assessing the merge-risk after the push.'),
  ];
  assert.deepEqual(parseMergeRisk(comments, 'agent'), { level: 'low', warn: 0 });
  assert.equal(parseMergeRisk([], 'agent'), null);
});

test('classifyFailure: format, typecheck, test, install, e2e shards and site', () => {
  const cause = (jobs) => classifyFailure(jobs)?.cause;
  assert.equal(cause([job('check', 'failure', 'Run pnpm format:check')]), 'format');
  assert.equal(cause([job('check', 'failure', 'Run pnpm typecheck')]), 'typecheck');
  assert.equal(cause([job('check', 'failure', 'Run pnpm test')]), 'test');
  assert.equal(cause([job('check', 'failure', 'Run pnpm install --frozen-lockfile')]), 'install');
  assert.equal(
    cause([job('check', 'success'), job('e2e-web (2)', 'failure', 'Run pnpm -F @mt/web e2e')]),
    'e2e-web shard 2',
  );
  assert.equal(cause([job('e2e-site', 'failure', 'Run pnpm -F @mt/site e2e')]), 'e2e-site');
  assert.equal(cause([job('e2e', 'failure', 'Run pnpm -F @mt/web e2e')]), 'e2e');
  assert.equal(
    cause([job('agents', 'failure', 'Check that legacy/ is unchanged')]),
    'agents: Check that legacy/ is unchanged',
  );
  assert.deepEqual(classifyFailure([job('check', 'failure')]), {
    job: 'check',
    step: 'unknown step',
    cause: 'check: unknown step',
  });
  assert.equal(classifyFailure([job('check', 'success')]), null);
});

test('jobBudget: two-thirds of the timeout', () => {
  assert.equal(jobBudget(9.1, 15).over, false);
  assert.equal(jobBudget(10.1, 15).over, true);
  assert.equal(jobBudget(10, 15).over, false);
});

test('branchOk: the R20 prefixes and Dependabot', () => {
  for (const ok of [
    'feat/budget',
    'fix/x',
    'chore/agents-ops',
    'docs/a.b',
    'refactor/ledger/do',
    'test/e2e',
    'dependabot/npm/x',
  ])
    assert.ok(branchOk(ok), ok);
  for (const bad of ['develop', 'main', 'feature/x', 'feat/', 'Feat/x', 'claude/xyz', undefined])
    assert.ok(!branchOk(bad), bad);
});

test('parseTimeouts: job ids, names and the default', () => {
  const yaml = [
    'name: CI',
    'on:',
    '  pull_request:',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - run: pnpm test',
    '  e2e-web:',
    '    name: e2e-web',
    '    timeout-minutes: 15',
    '  e2e:',
    "    name: 'e2e'",
    '    timeout-minutes: 15 # the old single job',
    'env:',
    '  timeout-minutes: 99',
  ].join('\n');
  const t = parseTimeouts(yaml);
  assert.equal(t.get('check'), 360);
  assert.equal(timeoutFor(t, 'e2e-web (1)'), 15);
  assert.equal(timeoutFor(t, 'e2e'), 15);
  assert.equal(timeoutFor(t, 'unknown'), 360);
});

test('summarize and formatMd: an empty window', () => {
  const s = summarize({ since: '2026-12-05', until: '2026-12-06' });
  assert.equal(s.prs, 0);
  assert.deepEqual(s.breaches, []);
  const md = formatMd(s);
  assert.match(md, /^- Metrics: 2026-12-05\.\.2026-12-06/);
  assert.match(md, /Breaches: none\./);
  for (const line of md.split('\n').slice(1)) assert.match(line, /^ {2}- /);
});

test('summarize: rounds, markers, CI causes, budgets, reverts and branch names', () => {
  const pr = (number, body, extra = {}) => ({
    number,
    title: `PR ${number}`,
    headRefName: 'feat/x',
    createdAt: '2026-12-05T08:00:00Z',
    mergedAt: '2026-12-05T10:00:00Z',
    body,
    comments: [{ author: { login: 'agent' }, body: `<!-- merge-risk: low warn=0 sha=${SHA} -->` }],
    ...extra,
  });
  const marker = (n) => `<!-- review-rounds: verifier=${n} ui-critic=0 last=${SHA} -->`;
  const timeouts = new Map([['e2e', 15]]);
  const s = summarize({
    since: '2026-12-05',
    until: '2026-12-06',
    login: 'agent',
    prs: [
      pr(1, marker(1)),
      pr(2, marker(4)),
      pr(3, marker(3)),
      pr(4, 'no marker', { headRefName: 'claude/xyz' }),
      pr(5, marker(2), { title: 'Revert "feat: x"' }),
      pr(120, 'no marker'),
      pr(121, 'no marker'),
      pr(122, 'release, no marker', { baseRefName: 'main', headRefName: 'develop' }),
    ],
    runs: [
      { id: 10, conclusion: 'failure', jobs: [job('check', 'failure', 'Run pnpm format:check')], timeouts },
      { id: 11, conclusion: 'failure', jobs: [job('check', 'failure', 'Run pnpm format:check')], timeouts },
      { id: 12, conclusion: 'success', jobs: [job('e2e', 'success', null, 13.4)], timeouts },
      { id: 13, conclusion: 'success', jobs: [job('e2e', 'success', null, 9.1)], timeouts },
    ],
    reverts: [],
    flaky: [],
  });
  assert.equal(s.rounds.medianVerifier, 2.5);
  assert.equal(s.rounds.maxVerifier, 4);
  assert.deepEqual(s.rounds.overThree, [2]);
  assert.deepEqual(s.rounds.notRecorded, [4, 120, 121]);
  // Only PRs above MARKER_AFTER_PR (120) need the marker; release PRs into main are listed apart.
  assert.deepEqual(s.roundsMissingAfterCutoff, [121]);
  assert.deepEqual(s.releases, [122]);
  assert.equal(s.prs, 7);
  assert.equal(s.risk.low, 7);
  assert.equal(s.hoursToMerge.median, 2);
  assert.deepEqual(s.ci.repeated, [{ step: 'check / Run pnpm format:check', n: 2 }]);
  assert.equal(s.jobs.find((j) => j.name === 'e2e').over, true);
  assert.deepEqual(s.reverts, ['#5']);
  assert.deepEqual(s.branchMisses, ['#4 claude/xyz']);
  assert.equal(s.breaches.length, 7);
  assert.match(formatMd(s), /e2e 13\.4\/15 min \(over two-thirds\)/);
});

test('summarize: review rounds from the run record of the PR branch, the marker as fallback', () => {
  const pr = (number, headRefName, body = '') => ({
    number,
    title: `PR ${number}`,
    headRefName,
    baseRefName: 'develop',
    createdAt: '2026-12-05T08:00:00Z',
    mergedAt: '2026-12-05T10:00:00Z',
    body,
    comments: [],
  });
  const marker = (n) => `<!-- review-rounds: verifier=${n} ui-critic=0 last=${SHA} -->`;
  const block = (slug, branch, verifier, uiCritic = 'n/a') =>
    `---\nslug: ${slug}\nbranch: ${branch}\npr: none\nstatus: done\nrepairs: 0/2\nactive_cycle: none\nverifier: ${verifier}\nui_critic: ${uiCritic}\nnext: nothing\n---\n`;
  const runRecord = (slug, branch, verifier, uiCritic) =>
    parseRunRecord(block(slug, branch, verifier, uiCritic), `${slug}.run.md`);
  const review = (n) => `rounds=${n} verdict=PASS sha=${SHA}`;
  const records = [
    runRecord('rec-only', 'feat/rec-only', review(3), review(2)),
    runRecord('both', 'feat/both', review(4)),
    parseRunRecord(block('bad', 'feat/bad', review(1)).replace('status: done', 'status: Done'), 'bad.run.md'),
    runRecord('not-yet', 'feat/not-yet', 'none'),
    runRecord('dup-a', 'feat/dup', review(5)),
    runRecord('dup-b', 'feat/dup', review(6)),
    { legacy: true },
  ];
  assert.ok(records[2].problems, 'the malformed fixture must not parse');
  const s = summarize({
    since: '2026-12-05',
    until: '2026-12-06',
    records,
    prs: [
      pr(119, 'feat/old'),
      pr(121, 'feat/rec-only'),
      pr(122, 'feat/marker-only', marker(2)),
      pr(123, 'feat/both', marker(1)),
      pr(124, 'feat/neither'),
      pr(125, 'feat/bad', marker(1)),
      pr(126, 'feat/not-yet', marker(2)),
      pr(127, 'feat/dup', marker(2)),
    ],
  });
  const by = Object.fromEntries(s.perPr.map((r) => [r.number, r.rounds]));
  assert.deepEqual(by[121], { verifier: 3, uiCritic: 2, last: SHA, source: 'run' });
  assert.deepEqual(by[122], { verifier: 2, uiCritic: 0, last: SHA, source: 'marker' });
  assert.equal(by[123].verifier, 4);
  assert.equal(by[123].source, 'run');
  assert.equal(by[124], null);
  assert.equal(by[125].source, 'marker');
  assert.equal(by[126].source, 'marker');
  assert.equal(by[127].source, 'marker');
  assert.deepEqual(s.rounds.conflicts, ['feat/dup']);
  assert.deepEqual(s.rounds.sources, { run: 2, marker: 4 });
  assert.deepEqual(s.rounds.notRecorded, [119, 124]);
  // Only PRs above MARKER_AFTER_PR need rounds; #119 has neither and is not a breach.
  assert.deepEqual(s.roundsMissingAfterCutoff, [124]);
  assert.ok(s.breaches.includes('review rounds not recorded after #120 (no run record or marker): #124'), s.breaches);
  const md = formatMd(s);
  assert.match(md, /\(run record 2, marker 4\)/);
  assert.match(md, /conflicting run records: feat\/dup/);
  // A record with ui_critic n/a counts 0 ui-critic rounds.
  assert.equal(
    summarize({ records: [runRecord('n', 'feat/n', review(1))], prs: [pr(130, 'feat/n')] }).perPr[0].rounds.uiCritic,
    0,
  );
});

// The CLI against a fake gh and a throwaway repo: read-only commands with fixed arguments, and md or json output.
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'metrics-test-')));
after(() => rmSync(tmp, { recursive: true, force: true }));

test('CLI: reads gh and git, prints md and json, and rejects bad arguments', () => {
  const bin = join(tmp, 'bin');
  const repo = join(tmp, 'repo');
  const calls = join(tmp, 'calls.log');
  mkdirSync(bin);
  mkdirSync(repo);
  const fakeGh = (callsPath, sha) => {
    const fs = require('node:fs');
    const args = process.argv.slice(2);
    fs.appendFileSync(callsPath, `${args.join(' ')}\n`);
    const out = (x) => console.log(JSON.stringify(x));
    if (args[0] === 'api' && args[1] === 'user') return out({ login: 'agent' });
    if (args[0] === 'pr' && args[1] === 'list')
      return out([
        {
          number: 7,
          title: 'Add x',
          headRefName: 'feat/x',
          baseRefName: 'develop',
          createdAt: '2026-12-05T08:00:00Z',
          mergedAt: '2026-12-05T09:00:00Z',
          body: '',
          comments: [],
        },
        {
          number: 8,
          title: 'Release',
          headRefName: 'develop',
          baseRefName: 'main',
          createdAt: '2026-12-05T08:00:00Z',
          mergedAt: '2026-12-05T09:30:00Z',
          body: '',
          comments: [],
        },
      ]);
    if (args[0] === 'run' && args[1] === 'list')
      return out([{ databaseId: 99, conclusion: 'failure', status: 'completed', headSha: sha }]);
    if (args[0] === 'run' && args[1] === 'view')
      return out({
        jobs: [
          {
            name: 'check',
            conclusion: 'failure',
            startedAt: '2026-12-05T08:00:00Z',
            completedAt: '2026-12-05T08:03:00Z',
            steps: [{ name: 'Run pnpm typecheck', conclusion: 'failure' }],
          },
        ],
      });
    process.exit(1);
  };
  const dated = { ...process.env, GIT_AUTHOR_DATE: '2026-12-05T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-05T12:00:00Z' };
  const git = (...args) =>
    execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      encoding: 'utf8',
      env: dated,
    });
  git('init', '-q', '-b', 'develop');
  mkdirSync(join(repo, '.github', 'workflows'), { recursive: true });
  writeFileSync(join(repo, '.github', 'workflows', 'ci.yml'), 'jobs:\n  check:\n    timeout-minutes: 4\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  git('commit', '-q', '--allow-empty', '-m', 'Revert "Add y"');
  git('update-ref', 'refs/remotes/origin/develop', 'HEAD');
  const sha = git('rev-parse', 'HEAD').trim();
  writeFileSync(
    join(bin, 'gh'),
    `#!/usr/bin/env node\nconst require = (await import('node:module')).createRequire(import.meta.url);\n(${fakeGh})(${JSON.stringify(calls)}, ${JSON.stringify(sha)});\n`,
  );
  chmodSync(join(bin, 'gh'), 0o755);
  const script = fileURLToPath(new URL('./metrics.mjs', import.meta.url));
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const run = (...args) => execFileSync(process.execPath, [script, ...args], { cwd: repo, env, encoding: 'utf8' });

  const md = run('--since', '2026-12-05', '--until', '2026-12-06');
  assert.match(md, /^- Metrics: 2026-12-05\.\.2026-12-06/);
  assert.match(md, /not recorded: #7\./);
  assert.match(md, /PRs merged into develop: 1; release PRs into main \(not counted below\): #8\./);
  assert.match(md, /Branch names off pattern: none\./);
  assert.doesNotMatch(md, /Incomplete/);
  // A run list as long as --max-runs may be cut off: say so.
  assert.match(
    run('--since', '2026-12-05', '--until', '2026-12-06', '--max-runs', '1'),
    /Incomplete: the CI run list hit --max-runs 1/,
  );
  assert.match(md, /1 failed: typecheck 1/);
  assert.match(md, /check 3\.0\/4 min \(over two-thirds\)/);
  assert.match(md, /Reverts: [0-9a-f]+ Revert "Add y"/);
  const json = JSON.parse(run('--since', '2026-12-05', '--until', '2026-12-06', '--format', 'json'));
  assert.equal(json.prs, 1);
  assert.deepEqual(json.releases, [8]);
  assert.equal(json.flaky, null);

  const log = execFileSync('cat', [calls], { encoding: 'utf8' });
  for (const line of log.trim().split('\n'))
    assert.match(
      line,
      /^(api user|pr list --state merged |run list --workflow ci\.yml |run view 99 --json jobs)/,
      line,
    );

  // A run record for PR #7's branch on origin/develop replaces "not recorded".
  mkdirSync(join(repo, 'docs', 'plans'), { recursive: true });
  writeFileSync(
    join(repo, 'docs', 'plans', 'x.run.md'),
    `---\nslug: x\nbranch: feat/x\npr: 7\nstatus: done\nrepairs: 0/2\nactive_cycle: none\nverifier: rounds=2 verdict=PASS sha=${SHA}\nui_critic: n/a\nnext: nothing\n---\n`,
  );
  git('add', '.');
  git('commit', '-q', '-m', 'run record');
  git('update-ref', 'refs/remotes/origin/develop', 'HEAD');
  const withRecord = run('--since', '2026-12-05', '--until', '2026-12-06');
  assert.match(withRecord, /median 2, max 2 \(run record 1, marker 0\); not recorded: none\./);

  assert.throws(
    () => run('--since', 'yesterday'),
    (e) => e.status === 2,
  );
  assert.throws(
    () => run('--since', '2026-12-05', '--format', 'html'),
    (e) => e.status === 2,
  );
});
