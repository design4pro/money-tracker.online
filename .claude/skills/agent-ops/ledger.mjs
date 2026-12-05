#!/usr/bin/env node
// Task ledger: the machine-readable block at the top of every docs/plans/<slug>.run.md (docs/agents/templates/run.md).
// The pure parser below is exported for ledger.test.mjs and metrics.mjs; it never throws.
import { basename } from 'node:path';

export const STATUSES = ['todo', 'in_progress', 'in_review', 'blocked', 'waiting_on_rafal', 'done', 'canceled'];
const KEYS = ['slug', 'branch', 'pr', 'status', 'repairs', 'active_cycle', 'verifier', 'ui_critic', 'next'];
const REVIEW = /^rounds=([1-9]\d*) verdict=(PASS|FAIL) sha=([0-9a-f]{40})$/;

/** A YAML-subset scalar: plain, 'single' ('' escapes ') or "double" (no escapes). Returns [value] or [, problem]. */
function scalar(key, raw) {
  if (raw.startsWith("'")) {
    const m = raw.match(/^'((?:[^']|'')*)'$/);
    return m ? [m[1].replace(/''/g, "'")] : [, `${key}: the single-quoted value is not closed; quote the whole value`];
  }
  if (raw.startsWith('"')) {
    const m = raw.match(/^"([^"\\]*)"$/);
    if (m) return [m[1]];
    return /\\/.test(raw)
      ? [, `${key}: escape sequences are not supported; use single quotes`]
      : [, `${key}: the double-quoted value is not closed; quote the whole value`];
  }
  if (raw.includes(' #')) return [, `${key}: ' #' starts a YAML comment; quote the value`];
  if (/: |:$/.test(raw)) return [, `${key}: ': ' in a plain value is ambiguous YAML; quote the value`];
  return [raw];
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
  if (lines[0] !== '---') return { legacy: true };
  const end = lines.indexOf('---', 1);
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
      const [v, problem] = scalar(key, value.trim());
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
