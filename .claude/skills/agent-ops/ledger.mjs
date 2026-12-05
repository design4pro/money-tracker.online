#!/usr/bin/env node
// Task ledger: the machine-readable block at the top of every docs/plans/<slug>.run.md (docs/agents/templates/run.md).
// It changes nothing: it reads files and runs only `git rev-parse`, `git ls-tree`, `git show`, `git for-each-ref` and
// (`--gh`) `gh pr view`, each through execFileSync with a fixed argument array. No fetch.
//   node .claude/skills/agent-ops/ledger.mjs [--root <dir>] [--ref <git-ref>]... [--remotes] [--gh] [--format md|json]
// Exit 0 when it listed (problems included, such as an unreadable run file), 1 when a ref does not resolve, 2 on a
// usage error or a --root that is not a directory.
// The parser and the pure helpers are exported for ledger.test.mjs and metrics.mjs; the parser never throws.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STATUSES = ['todo', 'in_progress', 'in_review', 'blocked', 'waiting_on_rafal', 'done', 'canceled'];
const KEYS = ['slug', 'branch', 'pr', 'status', 'repairs', 'active_cycle', 'verifier', 'ui_critic', 'next'];
const REVIEW = /^rounds=([1-9]\d*) verdict=(PASS|FAIL) sha=([0-9a-f]{40})$/;

/** A YAML-subset scalar: plain, 'single' ('' escapes ') or "double" (no escapes). Returns { value } or { problem }. */
function scalar(key, raw) {
  if (raw.startsWith("'")) {
    const m = raw.match(/^'((?:[^']|'')*)'$/);
    return m
      ? { value: m[1].replace(/''/g, "'") }
      : { problem: `${key}: the single-quoted value is not closed; quote the whole value` };
  }
  if (raw.startsWith('"')) {
    const m = raw.match(/^"([^"\\]*)"$/);
    if (m) return { value: m[1] };
    return /\\/.test(raw)
      ? { problem: `${key}: escape sequences are not supported; use single quotes` }
      : { problem: `${key}: the double-quoted value is not closed; quote the whole value` };
  }
  if (raw.includes(' #')) return { problem: `${key}: ' #' starts a YAML comment; quote the value` };
  if (/: |:$/.test(raw)) return { problem: `${key}: ': ' in a plain value is ambiguous YAML; quote the value` };
  return { value: raw };
}

/** `none`, `n/a` (when allowed), or `rounds=<n> verdict=<PASS|FAIL> sha=<40 hex>`. */
function review(key, value, allowNa, problems) {
  if (value === 'none') return null;
  if (allowNa && value === 'n/a') return 'n/a';
  const m = value.match(REVIEW);
  if (m) return { rounds: Number(m[1]), verdict: m[2], sha: m[3] };
  problems.push(
    `${key} "${value}" is not none${allowNa ? ', n/a' : ''} or "rounds=<n ≥ 1> verdict=<PASS|FAIL> sha=<40 lowercase hex>"`,
  );
  return undefined;
}

/**
 * Parses a run record. Returns { record } for a valid block, { legacy: true } for a file without one, or
 * { problems: [...] } with every problem found.
 */
export function parseRunRecord(text, fileName) {
  if (typeof text !== 'string') return { problems: ['not text'] };
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  if (!lines.join('').trim()) return { problems: ['the file is empty'] };
  const fence = (line) => line.trimEnd() === '---';
  if (!fence(lines[0])) return { legacy: true };
  const end = lines.findIndex((line, i) => i > 0 && fence(line));
  if (end < 0) return { problems: ['the block opened by --- on line 1 is not closed by a --- line'] };
  const problems = [];
  const raw = new Map();
  for (const [i, line] of lines.slice(1, end).entries()) {
    if (line === '') continue;
    const m = line.match(/^([a-z_]+):(?: (.*))?$/);
    if (!m) {
      problems.push(`line ${i + 2} is not "key: value" (lower-case key at the start of the line)`);
      continue;
    }
    const [, key, value = ''] = m;
    if (!KEYS.includes(key)) problems.push(`unknown key "${key}"; the keys are ${KEYS.join(', ')}`);
    else if (raw.has(key)) problems.push(`key "${key}" appears twice`);
    else {
      const { value: v, problem } = scalar(key, value.trim());
      if (problem) problems.push(problem);
      raw.set(key, v);
    }
  }
  for (const key of KEYS) if (!raw.has(key)) problems.push(`missing key "${key}"`);
  if (problems.length) return { problems };

  const get = (key) => raw.get(key) ?? '';
  const stem = typeof fileName === 'string' ? basename(fileName).replace(/\.run\.md$/, '') : '';
  const record = {};
  record.slug = get('slug');
  if (!fileName || !basename(fileName).endsWith('.run.md') || record.slug !== stem)
    problems.push(`slug "${record.slug}" differs from the file name "${fileName}" (<slug>.run.md)`);
  record.branch = get('branch');
  if (!/^[A-Za-z0-9._/-]+$/.test(record.branch)) problems.push(`branch "${record.branch}" is not a branch name`);
  const pr = get('pr');
  record.pr = pr === 'none' ? null : /^[1-9]\d*$/.test(pr) ? Number(pr) : undefined;
  if (record.pr === undefined) problems.push(`pr "${pr}" is not none or a PR number without #`);
  record.status = get('status');
  if (!STATUSES.includes(record.status))
    problems.push(`status "${record.status}" is not one of ${STATUSES.join(', ')}`);
  const repairs = get('repairs').match(/^([0-2])\/2$/);
  record.repairs = repairs ? Number(repairs[1]) : undefined;
  if (!repairs) problems.push(`repairs "${get('repairs')}" is not 0/2, 1/2 or 2/2`);
  const cycle = get('active_cycle');
  record.activeCycle = cycle === 'none' ? null : /^[12]$/.test(cycle) ? Number(cycle) : undefined;
  if (record.activeCycle === undefined) problems.push(`active_cycle "${cycle}" is not none, 1 or 2`);
  else if (repairs && record.activeCycle > record.repairs)
    problems.push(`active_cycle ${record.activeCycle} is above repairs ${record.repairs} started`);
  record.verifier = review('verifier', get('verifier'), false, problems);
  record.uiCritic = review('ui_critic', get('ui_critic'), true, problems);
  record.next = get('next');
  if (!record.next.trim()) problems.push('next is empty; say who does what next');
  return problems.length ? { problems } : { record };
}

const PLANS = 'docs/plans';
const RUN_FILE = /^docs\/plans\/[^/]+\.run\.md$/;
export const WORKING_TREE = 'working tree';
const git = (root, args) =>
  execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/** The branch a ref names: `origin/feat/x` and `refs/remotes/origin/feat/x` → `feat/x`. */
const refBranch = (ref) => ref.replace(/^refs\/(heads|remotes)\//, '').replace(/^origin\//, '');

/**
 * Every docs/plans/*.run.md as { slug, ref, file, result }: from the working tree under `root` when `refs` is empty,
 * else from each ref in order. Throws an Error with a one-line message when a ref does not resolve to a commit.
 */
export function readRunRecords({ root, refs = [] }) {
  const entries = [];
  const add = (ref, file, text) =>
    entries.push({ slug: basename(file).replace(/\.run\.md$/, ''), ref, file, result: parseRunRecord(text, file) });
  if (!refs.length) {
    const dir = join(root, PLANS);
    const names = existsSync(dir) ? readdirSync(dir).sort() : [];
    for (const name of names.filter((n) => n.endsWith('.run.md'))) {
      const file = `${PLANS}/${name}`;
      try {
        add(WORKING_TREE, file, readFileSync(join(dir, name), 'utf8'));
      } catch (error) {
        const reason = `unreadable (${error.code ?? error.message.split('\n')[0]})`;
        entries.push({
          slug: basename(file).replace(/\.run\.md$/, ''),
          ref: WORKING_TREE,
          file,
          result: { problems: [reason] },
        });
      }
    }
    return entries;
  }
  for (const ref of refs) {
    try {
      git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    } catch {
      throw new Error(`ref "${ref}" does not resolve to a commit in ${root}`);
    }
    const names = git(root, ['ls-tree', '-z', '--full-tree', '--name-only', ref, '--', `${PLANS}/`]).split('\0');
    for (const file of names.filter((n) => RUN_FILE.test(n)).sort())
      add(ref, file, git(root, ['show', `${ref}:${file}`]));
  }
  return entries;
}

/**
 * One entry per slug. A valid record beats any problem; among records, the one whose `branch` equals its ref's branch
 * wins, else the first ref listed. A slug with no valid record keeps its first problem entry.
 */
export function pickPerSlug(entries) {
  const bySlug = new Map();
  for (const e of entries) bySlug.set(e.slug, [...(bySlug.get(e.slug) ?? []), e]);
  return [...bySlug.values()].map((group) => {
    const valid = group.filter((e) => e.result.record);
    if (!valid.length) return group[0];
    return valid.find((e) => e.ref !== WORKING_TREE && e.result.record.branch === refBranch(e.ref)) ?? valid[0];
  });
}

/** The recorded status, plus what a merged or closed PR implies when the record has not caught up (D-4). */
export function derivedStatus(status, prState) {
  if (prState === 'MERGED' && status !== 'done') return `${status} → done (PR merged)`;
  if (prState === 'CLOSED' && status !== 'canceled') return `${status} → canceled (PR closed)`;
  return status;
}

const WAITING = new Set(['waiting_on_rafal', 'blocked']);
const cell = (text) => String(text).replace(/\|/g, '\\|');
const pass = (review) => (review === 'n/a' ? 'n/a' : review?.verdict === 'PASS' ? review.sha.slice(0, 7) : '-');

/** The md listing: the table, `## Waiting on Rafał`, `## Problems`. rows: [{ record, ref, status }]. */
export function formatLedger({ records, problems }) {
  const out = [];
  if (records.length) {
    out.push('| slug | status | repairs | PR | last PASS SHA (verifier, ui-critic) | next |');
    out.push('| --- | --- | --- | --- | --- | --- |');
    for (const { record: r, status } of records)
      out.push(
        `| ${[r.slug, status, `${r.repairs}/2`, r.pr ? `#${r.pr}` : 'none', `verifier ${pass(r.verifier)}, ui-critic ${pass(r.uiCritic)}`, r.next].map(cell).join(' | ')} |`,
      );
  } else out.push('No run records.');
  const waiting = records.filter((r) => WAITING.has(r.record.status));
  out.push('', '## Waiting on Rafał', '');
  out.push(...(waiting.length ? waiting.map(({ record: r }) => `- ${r.slug} (${r.status}): ${r.next}`) : ['- none']));
  out.push('', '## Problems', '');
  out.push(...(problems.length ? problems.map((p) => `- ${p.ref}: ${p.file} — ${p.reason}`) : ['- none']));
  return out.join('\n');
}

const USAGE = 'usage: ledger.mjs [--root <dir>] [--ref <git-ref>]... [--remotes] [--gh] [--format md|json]';

function cli(argv) {
  const usage = () => (console.error(USAGE), process.exit(2));
  let root = fileURLToPath(new URL('../../..', import.meta.url));
  const refs = [];
  let remotes = false;
  let gh = false;
  let format = 'md';
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('-')) usage();
      return v;
    };
    if (flag === '--root') root = resolve(value());
    else if (flag === '--ref') refs.push(value());
    else if (flag === '--format') format = value();
    else if (flag === '--remotes') remotes = true;
    else if (flag === '--gh') gh = true;
    else usage();
  }
  if (!/^(md|json)$/.test(format)) usage();
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`ledger: --root "${root}" is not a directory`);
    process.exit(2);
  }
  let entries;
  try {
    if (remotes) {
      const listed = git(root, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin/'])
        .split('\n')
        .filter((r) => r && r !== 'origin' && r !== 'origin/HEAD' && r !== 'origin/develop');
      refs.push('origin/develop', ...listed);
    }
    entries = readRunRecords({ root, refs });
  } catch (error) {
    console.error(`ledger: ${error.message.split('\n')[0]}`);
    process.exit(1);
  }
  const picked = pickPerSlug(entries).sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const problems = picked
    .filter((e) => !e.result.record)
    .map((e) => ({
      ref: e.ref,
      file: e.file,
      reason: e.result.legacy ? 'no run block (legacy record)' : e.result.problems.join('; '),
    }))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
  const records = picked
    .filter((e) => e.result.record)
    .map((e) => {
      let status = e.result.record.status;
      if (gh && e.result.record.pr) {
        try {
          const pr = String(e.result.record.pr);
          const state = JSON.parse(
            execFileSync('gh', ['pr', 'view', pr, '--json', 'state'], {
              cwd: root,
              encoding: 'utf8',
              stdio: ['ignore', 'pipe', 'pipe'],
            }),
          ).state;
          status = derivedStatus(status, state);
        } catch {
          problems.push({ ref: e.ref, file: e.file, reason: `gh pr view ${e.result.record.pr} failed` });
        }
      }
      return { record: e.result.record, ref: e.ref, status };
    });
  if (format === 'json') {
    const flat = records.map(({ record, ref, status }) => ({ ...record, ref, status, recordedStatus: record.status }));
    console.log(
      JSON.stringify({ records: flat, waiting: flat.filter((r) => WAITING.has(r.recordedStatus)), problems }, null, 2),
    );
  } else console.log(formatLedger({ records, problems }));
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (entry === realpathSync(fileURLToPath(import.meta.url))) cli(process.argv.slice(2));
