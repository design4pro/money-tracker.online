#!/usr/bin/env node
// Team metrics for a retro window, read from GitHub and git. It changes nothing: it runs only `gh api user`,
// `gh pr list`, `gh run list`, `gh run view`, `git log`, `git show`, and (through ledger.mjs) `git rev-parse` and
// `git ls-tree`, each through execFileSync with a fixed argument array.
//   node .claude/skills/agent-ops/metrics.mjs --since <YYYY-MM-DD> [--until <YYYY-MM-DD>] [--format md|json] [--flaky]
//     [--max-runs <n>]
// The pure parsers below are exported for metrics.test.mjs; the CLI runs only when this file is the entry point.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { readRunRecords } from './ledger.mjs';

/** Branch names a PR may use (R20), plus Dependabot's. */
export const BRANCH = /^(feat|fix|chore|docs|refactor|test)\/[a-z0-9][a-z0-9._/-]*$|^dependabot\//;
/**
 * PRs numbered above this must have their review rounds recorded (run record or marker): #120 was the next PR number
 * when the marker was added, so no PR opened before it counts.
 */
export const MARKER_AFTER_PR = 120;
/** GitHub's default job timeout, in minutes. */
const DEFAULT_TIMEOUT = 360;

/**
 * The deployer's `<!-- review-rounds: verifier=<n> ui-critic=<n> last=<sha> -->` marker: the rounds, null when the body
 * has none, or { malformed: true } when it has one that does not parse.
 */
export function parseReviewMarker(body) {
  const line = (body ?? '').match(/<!--\s*review-rounds:[^\n]*?-->/);
  if (!line) return null;
  const m = line[0].match(/^<!-- review-rounds: verifier=(\d+) ui-critic=(\d+) last=([0-9a-f]{7,40}) -->$/);
  if (!m) return { malformed: true };
  return { verifier: Number(m[1]), uiCritic: Number(m[2]), last: m[3] };
}

/** The level and ⚠️ count of the latest merge-risk comment by `login`, or null. */
export function parseMergeRisk(comments, login) {
  const mark = (comments ?? [])
    .filter((c) => c?.author?.login === login)
    .map((c) =>
      (c.body ?? '').split(/\r?\n/)[0].match(/^<!-- merge-risk: (low|medium|high) warn=(\d+) sha=[0-9a-f]{40} -->$/),
    )
    .filter(Boolean)
    .at(-1);
  return mark ? { level: mark[1], warn: Number(mark[2]) } : null;
}

/** The first failed job and step of a run, and a short cause: format, typecheck, test, install, e2e-web shard N, … */
export function classifyFailure(jobs) {
  const job = (jobs ?? []).find((j) => j.conclusion === 'failure');
  if (!job) return null;
  const step = (job.steps ?? []).find((s) => s.conclusion === 'failure')?.name ?? 'unknown step';
  const shard = job.name.match(/^e2e-web \((\d+)/)?.[1];
  let cause;
  if (/install/i.test(step)) cause = 'install';
  else if (shard) cause = `e2e-web shard ${shard}`;
  else if (/^e2e-site/.test(job.name)) cause = 'e2e-site';
  else if (/^e2e/.test(job.name)) cause = 'e2e';
  else if (/format/i.test(step)) cause = 'format';
  else if (/typecheck/i.test(step)) cause = 'typecheck';
  else if (/\btest\b/i.test(step)) cause = 'test';
  else cause = `${job.name}: ${step}`;
  return { job: job.name, step, cause };
}

/** Minutes a job ran, from its startedAt and completedAt, or null for a skipped or unfinished job. */
export function jobMinutes(job) {
  const ms = Date.parse(job?.completedAt) - Date.parse(job?.startedAt);
  return job?.conclusion === 'skipped' || !(ms >= 0) ? null : ms / 60000;
}

/** A job's share of its timeout; over when it passes two-thirds (R21). */
export function jobBudget(minutes, timeout) {
  const ratio = minutes / timeout;
  return { minutes, timeout, ratio, over: ratio > 2 / 3 };
}

export const branchOk = (name) => BRANCH.test(name ?? '');

/**
 * `timeout-minutes` per job from a workflow file, keyed by the job's id and its `name:`. Reads only the two-space job
 * keys under `jobs:`, which is how ci.yml is written.
 */
export function parseTimeouts(yaml) {
  const out = new Map();
  let inJobs = false;
  let job = null;
  for (const line of (yaml ?? '').split('\n')) {
    if (/^\S/.test(line)) inJobs = /^jobs:\s*$/.test(line);
    else if (inJobs && /^ {2}[\w-]+:\s*$/.test(line)) {
      job = { keys: [line.trim().slice(0, -1)], timeout: DEFAULT_TIMEOUT };
      out.set(job.keys[0], job);
    } else if (inJobs && job) {
      const timeout = line.match(/^ {4}timeout-minutes:\s*(\d+)/)?.[1];
      const name = line.match(/^ {4}name:\s*['"]?([^'"#]+?)['"]?\s*$/)?.[1];
      if (timeout) job.timeout = Number(timeout);
      if (name) out.set(name, job);
    }
  }
  return new Map([...out].map(([key, j]) => [key, j.timeout]));
}

/** The timeout of a job by its display name; a matrix job "e2e-web (1)" uses its base name. */
export const timeoutFor = (timeouts, name) =>
  timeouts.get(name) ?? timeouts.get(name.replace(/\s*\(.*\)$/, '')) ?? DEFAULT_TIMEOUT;

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * A PR's review rounds: from the run record of its branch when exactly one parses and its verifier is not `none`,
 * else from the PR-body marker. byBranch: Map of branch → parsed records.
 */
function roundsFor(pr, byBranch) {
  const found = byBranch.get(pr.headRefName) ?? [];
  const r = found.length === 1 ? found[0] : null;
  if (r?.verifier) {
    const ui = typeof r.uiCritic === 'object' && r.uiCritic ? r.uiCritic.rounds : 0;
    return { verifier: r.verifier.rounds, uiCritic: ui, last: r.verifier.sha, source: 'run' };
  }
  const marker = parseReviewMarker(pr.body);
  return marker && !marker.malformed ? { ...marker, source: 'marker' } : marker;
}

/**
 * Everything the retro records, and the threshold breaches that become lessons. Input:
 * prs: [{ number, title, headRefName, baseRefName, createdAt, mergedAt, body, comments }], login: the gh user,
 * records: parseRunRecord results from origin/develop (`{ record }`, `{ legacy }` or `{ problems }`),
 * runs: [{ id, conclusion, jobs, timeouts: Map }], reverts: [subject], flaky: [{ id, count }] or null (not checked),
 * truncated: the lists a CLI limit may have cut off. Release PRs into main are listed apart and left out of the rest.
 */
export function summarize({
  since,
  until,
  prs = [],
  login = '',
  runs = [],
  reverts = [],
  flaky = null,
  truncated = [],
  records = [],
}) {
  const byBranch = new Map();
  for (const { record } of records.filter((r) => r?.record))
    byBranch.set(record.branch, [...(byBranch.get(record.branch) ?? []), record]);
  const releases = prs.filter((pr) => pr.baseRefName === 'main').map((pr) => pr.number);
  const rows = prs
    .filter((pr) => pr.baseRefName !== 'main')
    .map((pr) => ({
      number: pr.number,
      branch: pr.headRefName,
      rounds: roundsFor(pr, byBranch),
      risk: parseMergeRisk(pr.comments, login),
      hours: (Date.parse(pr.mergedAt) - Date.parse(pr.createdAt)) / 3600000,
      afterCutoff: pr.number > MARKER_AFTER_PR,
      revert: /^Revert\b/.test(pr.title ?? ''),
    }));
  const recorded = rows.filter((r) => r.rounds && !r.rounds.malformed);
  const verifierRounds = recorded.map((r) => r.rounds.verifier);
  const failures = runs
    .filter((r) => r.conclusion === 'failure')
    .map((r) => ({ id: r.id, ...(classifyFailure(r.jobs) ?? { job: 'unknown', step: 'unknown', cause: 'unknown' }) }));
  const byStep = new Map();
  for (const f of failures) byStep.set(`${f.job} / ${f.step}`, (byStep.get(`${f.job} / ${f.step}`) ?? 0) + 1);
  const budgets = new Map();
  for (const run of runs)
    for (const job of run.jobs ?? []) {
      const minutes = jobMinutes(job);
      if (minutes === null) continue;
      const b = jobBudget(minutes, timeoutFor(run.timeouts ?? new Map(), job.name));
      const key = job.name;
      if (!budgets.has(key) || budgets.get(key).ratio < b.ratio) budgets.set(key, b);
    }
  const summary = {
    window: { since, until },
    prs: rows.length,
    releases,
    truncated,
    rounds: {
      recorded: recorded.length,
      notRecorded: rows.filter((r) => !r.rounds).map((r) => r.number),
      malformed: rows.filter((r) => r.rounds?.malformed).map((r) => r.number),
      medianVerifier: median(verifierRounds),
      maxVerifier: verifierRounds.length ? Math.max(...verifierRounds) : null,
      overThree: recorded.filter((r) => r.rounds.verifier > 3).map((r) => r.number),
      sources: {
        run: recorded.filter((r) => r.rounds.source === 'run').length,
        marker: recorded.filter((r) => r.rounds.source === 'marker').length,
      },
      conflicts: [...byBranch].filter(([, rs]) => rs.length > 1).map(([branch]) => branch),
    },
    perPr: rows.map((r) => ({ number: r.number, branch: r.branch, rounds: r.rounds })),
    roundsMissingAfterCutoff: rows
      .filter((r) => r.afterCutoff && (!r.rounds || r.rounds.malformed))
      .map((r) => r.number),
    risk: Object.fromEntries(
      ['low', 'medium', 'high'].map((level) => [level, rows.filter((r) => r.risk?.level === level).length]),
    ),
    riskNone: rows.filter((r) => !r.risk).length,
    riskWarn: rows.filter((r) => r.risk?.warn > 0).map((r) => r.number),
    hoursToMerge: {
      median: median(rows.map((r) => r.hours)),
      max: rows.length ? Math.max(...rows.map((r) => r.hours)) : null,
    },
    ci: {
      runs: runs.length,
      failures,
      repeated: [...byStep].filter(([, n]) => n >= 2).map(([step, n]) => ({ step, n })),
    },
    jobs: [...budgets].map(([name, b]) => ({ name, ...b })),
    flaky,
    reverts: [...reverts, ...rows.filter((r) => r.revert).map((r) => `#${r.number}`)],
    branchMisses: rows.filter((r) => !branchOk(r.branch)).map((r) => `#${r.number} ${r.branch}`),
  };
  const s = summary;
  summary.breaches = [
    s.rounds.medianVerifier > 2 && `median verifier rounds ${s.rounds.medianVerifier} > 2`,
    s.rounds.overThree.length && `PRs over 3 verifier rounds: ${s.rounds.overThree.map((n) => `#${n}`).join(', ')}`,
    s.roundsMissingAfterCutoff.length &&
      `review rounds not recorded after #${MARKER_AFTER_PR} (no run record or marker): ${s.roundsMissingAfterCutoff.map((n) => `#${n}`).join(', ')}`,
    ...s.ci.repeated.map((r) => `CI failed twice or more at ${r.step} (${r.n})`),
    ...s.jobs
      .filter((j) => j.over)
      .map((j) => `${j.name} took ${j.minutes.toFixed(1)} of ${j.timeout} min, over two-thirds`),
    s.flaky?.length && `flaky e2e in runs ${s.flaky.map((f) => f.id).join(', ')}`,
    s.reverts.length && `reverts: ${s.reverts.join(', ')}`,
    s.branchMisses.length && `branch names off pattern: ${s.branchMisses.join(', ')}`,
  ].filter(Boolean);
  return summary;
}

/** The `- Metrics:` field a retro pastes before `- Lessons:`. */
export function formatMd(s) {
  const list = (xs) => (xs.length ? xs.map((n) => `#${n}`).join(', ') : 'none');
  const h = (x) => (x === null ? 'n/a' : `${x.toFixed(1)} h`);
  const causes = new Map();
  for (const f of s.ci.failures) causes.set(f.cause, (causes.get(f.cause) ?? 0) + 1);
  const lines = [
    `- Metrics: ${s.window.since}..${s.window.until} (\`node .claude/skills/agent-ops/metrics.mjs\`)`,
    `  - PRs merged into develop: ${s.prs}; release PRs into main (not counted below): ${list(s.releases ?? [])}. Review rounds (verifier): median ${s.rounds.medianVerifier ?? 'n/a'}, max ${s.rounds.maxVerifier ?? 'n/a'} (run record ${s.rounds.sources.run}, marker ${s.rounds.sources.marker}); not recorded: ${list(s.rounds.notRecorded)}${s.rounds.malformed.length ? `; malformed: ${list(s.rounds.malformed)}` : ''}${s.rounds.conflicts.length ? `; conflicting run records: ${s.rounds.conflicts.join(', ')}` : ''}.`,
    `  - Merge risk: low ${s.risk.low}, medium ${s.risk.medium}, high ${s.risk.high}, none ${s.riskNone}; warn > 0: ${list(s.riskWarn)}. Time to merge: median ${h(s.hoursToMerge.median)}, max ${h(s.hoursToMerge.max)}.`,
    `  - CI (ci.yml): ${s.ci.runs} runs, ${s.ci.failures.length} failed${s.ci.failures.length ? `: ${[...causes].map(([c, n]) => `${c} ${n}`).join(', ')}` : ''}.`,
    `  - Slowest run per job against its timeout: ${s.jobs.length ? s.jobs.map((j) => `${j.name} ${j.minutes.toFixed(1)}/${j.timeout} min${j.over ? ' (over two-thirds)' : ''}`).join(', ') : 'no jobs'}.`,
    `  - Flaky e2e: ${s.flaky === null ? 'not checked' : s.flaky.length ? s.flaky.map((f) => `run ${f.id} (${f.count})`).join(', ') : 'none'}. Reverts: ${s.reverts.length ? s.reverts.join(', ') : 'none'}. Branch names off pattern: ${s.branchMisses.length ? s.branchMisses.join(', ') : 'none'}.`,
    '  - Cost per agent: not recorded.',
    ...(s.truncated?.length ? [`  - Incomplete: ${s.truncated.join('; ')}.`] : []),
    `  - Breaches: ${s.breaches.length ? s.breaches.join('; ') : 'none'}.`,
  ];
  return lines.join('\n');
}

function cli(argv) {
  const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
  const since = opt('--since');
  const until = opt('--until', new Date().toISOString().slice(0, 10));
  const format = opt('--format', 'md');
  const maxRuns = Number(opt('--max-runs', '100'));
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (!date.test(since ?? '') || !date.test(until) || !/^(md|json)$/.test(format) || !(maxRuns > 0)) {
    console.error(
      'usage: metrics.mjs --since <YYYY-MM-DD> [--until <YYYY-MM-DD>] [--format md|json] [--flaky] [--max-runs <n>]',
    );
    process.exit(2);
  }
  const run = (cmd, args) =>
    execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const gh = (...args) => JSON.parse(run('gh', args));
  const login = gh('api', 'user').login;
  const prs = gh(
    'pr',
    'list',
    '--state',
    'merged',
    '--search',
    `merged:${since}..${until}`,
    '--limit',
    '500',
    '--json',
    'number,title,headRefName,baseRefName,createdAt,mergedAt,body,comments',
  );
  const list = gh(
    'run',
    'list',
    '--workflow',
    'ci.yml',
    '--created',
    `${since}..${until}`,
    '--limit',
    String(maxRuns),
    '--json',
    'databaseId,conclusion,status,headSha',
  );
  const truncated = [];
  if (prs.length >= 500) truncated.push('the PR list hit its limit of 500, so older PRs are missing');
  if (list.length >= maxRuns)
    truncated.push(`the CI run list hit --max-runs ${maxRuns}, so older runs are missing; raise --max-runs`);
  for (const line of truncated) console.error(`warning: ${line}`);
  const completed = list.filter((r) => r.status === 'completed');
  // Each run's timeouts come from ci.yml at its head commit, falling back to the checked-out file.
  const local = (() => {
    try {
      return readFileSync('.github/workflows/ci.yml', 'utf8');
    } catch {
      return '';
    }
  })();
  const yamlAt = new Map();
  const timeoutsAt = (sha) => {
    if (!yamlAt.has(sha)) {
      let yaml = local;
      try {
        yaml = run('git', ['show', `${sha}:.github/workflows/ci.yml`]);
      } catch {}
      yamlAt.set(sha, parseTimeouts(yaml));
    }
    return yamlAt.get(sha);
  };
  const runs = completed.map((r) => ({
    id: r.databaseId,
    conclusion: r.conclusion,
    jobs: gh('run', 'view', String(r.databaseId), '--json', 'jobs').jobs,
    timeouts: timeoutsAt(r.headSha),
  }));
  let flaky = null;
  if (argv.includes('--flaky')) {
    flaky = [];
    for (const r of runs)
      for (const job of r.jobs.filter((j) => /^e2e/.test(j.name) && j.conclusion === 'success')) {
        const log = run('gh', ['run', 'view', String(r.id), '--log', '--job', String(job.databaseId)]);
        const count = Number(log.match(/\b(\d+) flaky\b/)?.[1] ?? 0);
        if (count) flaky.push({ id: r.id, count });
      }
  }
  const reverts = run('git', [
    'log',
    'origin/develop',
    `--since=${since}T00:00:00`,
    `--until=${until}T23:59:59`,
    '--grep=^Revert',
    '--format=%h %s',
  ])
    .split('\n')
    .filter(Boolean);
  // Review rounds of merged PRs come from the run records on origin/develop, the PR-body marker as fallback.
  let records = [];
  try {
    records = readRunRecords({ root: process.cwd(), refs: ['origin/develop'] }).map((e) => e.result);
  } catch (error) {
    truncated.push(`run records not read (${error.message.split('\n')[0]}), so rounds come from markers only`);
  }
  const summary = summarize({ since, until, prs, login, runs, reverts, flaky, truncated, records });
  console.log(format === 'json' ? JSON.stringify(summary, null, 2) : formatMd(summary));
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (entry === realpathSync(fileURLToPath(import.meta.url))) cli(process.argv.slice(2));
