// Tests for ledger.mjs: `node --test .claude/skills/agent-ops/ledger.test.mjs`.
// Fixtures are inline strings, so the formatter never rewrites them.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseRunRecord } from './ledger.mjs';

const SHA = 'a'.repeat(40);
const BLOCK = {
  slug: 'demo-task',
  branch: 'feat/demo-task',
  pr: '133',
  status: 'in_review',
  repairs: '1/2',
  active_cycle: '1',
  verifier: `rounds=2 verdict=PASS sha=${SHA}`,
  ui_critic: 'n/a',
  next: 'Rafał merges the PR',
};
/** A run file: the block from BLOCK plus overrides (null drops a key), then a body. */
const file = (overrides = {}, body = '\n# demo-task: durable run\n') => {
  const lines = Object.entries({ ...BLOCK, ...overrides })
    .filter(([, v]) => v !== null)
    .map(([k, v]) => `${k}: ${v}`);
  return `---\n${lines.join('\n')}\n---\n${body}`;
};
const NAME = 'demo-task.run.md';
const ok = (text, name = NAME) => {
  const res = parseRunRecord(text, name);
  assert.ok(res.record, JSON.stringify(res));
  return res.record;
};
const bad = (text, pattern, name = NAME) => {
  const res = parseRunRecord(text, name);
  assert.ok(res.problems?.length, `expected problems, got ${JSON.stringify(res)}`);
  assert.match(res.problems.join('\n'), pattern);
};

test('a filled block parses into typed fields', () => {
  assert.deepEqual(ok(file()), {
    slug: 'demo-task',
    branch: 'feat/demo-task',
    pr: 133,
    status: 'in_review',
    repairs: 1,
    activeCycle: 1,
    verifier: { rounds: 2, verdict: 'PASS', sha: SHA },
    uiCritic: 'n/a',
    next: 'Rafał merges the PR',
  });
  const r = ok(file({ pr: 'none', active_cycle: 'none', verifier: 'none', ui_critic: 'none', repairs: '0/2' }));
  assert.equal(r.pr, null);
  assert.equal(r.activeCycle, null);
  assert.equal(r.verifier, null);
  assert.equal(r.uiCritic, null);
  assert.equal(r.repairs, 0);
});

test('the run template filled with real values parses', async () => {
  const { readFileSync } = await import('node:fs');
  const template = readFileSync(new URL('../../../docs/agents/templates/run.md', import.meta.url), 'utf8');
  const filled = template
    .replace('slug: <slug>', 'slug: demo-task')
    .replace('branch: <branch>', 'branch: feat/demo-task');
  const r = ok(filled);
  assert.equal(r.status, 'todo');
  assert.equal(r.uiCritic, 'n/a');
});

test('no block is legacy; an empty file or an unclosed block is a problem', () => {
  assert.deepEqual(parseRunRecord('# old: durable run\n\n- Stage: verify\n', NAME), { legacy: true });
  bad('', /empty/);
  bad('   \n', /empty/);
  bad(`---\nslug: demo-task\nbranch: feat/x\n`, /not closed/);
});

test('CRLF line ends and a UTF-8 BOM are accepted', () => {
  ok(file().replace(/\n/g, '\r\n'));
  ok(`\uFEFF${file()}`);
});

test("oxfmt's single quotes and double quotes are unquoted; ' #' and ': ' in a plain value are problems", () => {
  assert.equal(ok(file({ next: "'Rafał: merge PR #133'" })).next, 'Rafał: merge PR #133');
  assert.equal(ok(file({ next: '"Rafał: merge PR #133"' })).next, 'Rafał: merge PR #133');
  assert.equal(ok(file({ next: "'it''s mine'" })).next, "it's mine");
  bad(file({ next: 'merge PR #133 now' }), /next.*' #'.*quote/);
  bad(file({ next: 'Rafał: merge' }), /next.*': '.*quote/);
  bad(file({ next: '"say \\"hi\\""' }), /next.*escape/);
  bad(file({ next: "'unclosed" }), /next.*quote/);
});

test('keys: duplicate, unknown (also __proto__ and constructor), missing, malformed line', () => {
  bad(file({}, '').replace('status: in_review', 'status: in_review\nstatus: done'), /status.*twice/);
  bad(file().replace('status: in_review', 'status: in_review\nowner: lead'), /unknown key "owner"/);
  bad(file().replace('status: in_review', 'status: in_review\n__proto__: x'), /unknown key "__proto__"/);
  bad(file().replace('status: in_review', 'status: in_review\nconstructor: x'), /unknown key "constructor"/);
  bad(file({ next: null }), /missing key "next"/);
  bad(file().replace('status: in_review', '  status: in_review'), /line 5.*key: value/);
  bad(file().replace('status: in_review', 'Status: in_review'), /line 5.*key: value/);
  assert.equal(parseRunRecord(file().replace('status: in_review', '__proto__: x'), NAME).record, undefined);
  assert.equal({}.polluted, undefined);
});

test('slug must equal the file stem', () => {
  bad(file({ slug: 'other' }), /slug "other".*demo-task/);
  ok(file(), '/abs/path/docs/plans/demo-task.run.md');
  bad(file(), /slug/, 'demo-task.md');
});

test('status outside the set, or in another case, fails', () => {
  for (const status of ['todo', 'in_progress', 'in_review', 'blocked', 'waiting_on_rafal', 'done', 'canceled'])
    ok(file({ status }));
  bad(file({ status: 'verify' }), /status "verify"/);
  bad(file({ status: 'Done' }), /status "Done"/);
  bad(file({ status: '' }), /status/);
});

test('repairs and active_cycle', () => {
  for (const repairs of ['3/2', '1/3', '01/2', '-1/2', '1 / 2', '1/2/2']) bad(file({ repairs }), /repairs/);
  bad(file({ repairs: '1/2', active_cycle: '2' }), /active_cycle 2.*repairs 1/);
  bad(file({ repairs: '0/2', active_cycle: '1' }), /active_cycle 1.*repairs 0/);
  bad(file({ active_cycle: '0' }), /active_cycle/);
  bad(file({ active_cycle: '3', repairs: '2/2' }), /active_cycle/);
  ok(file({ repairs: '2/2', active_cycle: '2' }));
});

test('pr is none or a positive integer', () => {
  for (const pr of ['#12', '0', '12a', '-3', '012', '']) bad(file({ pr }), /pr/);
});

test('verifier and ui_critic', () => {
  for (const sha of ['a'.repeat(7), 'A'.repeat(40), 'a'.repeat(41), 'g'.repeat(40)])
    bad(file({ verifier: `rounds=1 verdict=PASS sha=${sha}` }), /verifier/);
  bad(file({ verifier: `rounds=1 verdict=pass sha=${SHA}` }), /verifier/);
  bad(file({ verifier: `rounds=-1 verdict=PASS sha=${SHA}` }), /verifier/);
  bad(file({ verifier: `rounds=0 verdict=PASS sha=${SHA}` }), /verifier/);
  bad(file({ verifier: `verdict=PASS rounds=1 sha=${SHA}` }), /verifier/);
  bad(file({ verifier: 'n/a' }), /verifier/);
  assert.deepEqual(ok(file({ ui_critic: `rounds=3 verdict=FAIL sha=${SHA}` })).uiCritic, {
    rounds: 3,
    verdict: 'FAIL',
    sha: SHA,
  });
  bad(file({ ui_critic: 'N/A' }), /ui_critic/);
});

test('branch and next must be one non-empty token / line', () => {
  bad(file({ branch: 'feat/a b' }), /branch/);
  bad(file({ branch: '' }), /branch/);
  bad(file({ next: '' }), /next/);
});

test('a later --- in the body is ignored, and every problem is reported at once', () => {
  ok(file({}, '\n# body\n\n---\n\nstatus: nonsense\n'));
  const res = parseRunRecord(file({ status: 'x', pr: 'y' }), NAME);
  assert.equal(res.problems.length, 2, res.problems.join('\n'));
});

test('odd input never throws', () => {
  for (const input of [undefined, null, 42, '---', '---\n---', '---\n:\n---', '\uFEFF', '---\r\n---\r\n'])
    assert.doesNotThrow(() => parseRunRecord(input, NAME));
  assert.doesNotThrow(() => parseRunRecord(file(), undefined));
});
