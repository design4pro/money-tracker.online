import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  startRun,
  resumeRun,
  assertContract,
  registerFinding,
  commit,
  beginRepair,
  review,
  finishReassessment,
  certifyChecks,
  canDeploy,
  validateRetro,
} from './sdlc-state.mjs';

const BASE = 'a'.repeat(40),
  HEAD = 'b'.repeat(40),
  NEW = 'c'.repeat(40);
const contract = {
  id: 'scoped-task',
  ac: [{ id: 'AC-1', outcome: 'Requested behavior works' }],
  nonGoals: ['Unrelated dashboard polish'],
  checks: ['check', 'e2e'],
};
const run = () =>
  startRun({
    contract,
    base: BASE,
    head: HEAD,
    baseline: { sha: BASE, results: [{ command: 'pnpm test', result: 'pass', evidence: 'base.log' }] },
  });
const finding = {
  id: 'F-1',
  severity: 'major',
  evidence: 'head.log:12',
  baseStatus: 'pre-existing',
  relation: 'unrelated',
};
const passed = (s, reviewer = 'verifier') =>
  review(s, {
    reviewer,
    head: s.head,
    verdict: 'PASS',
    evidence: ['diff / test.log'],
    acceptance: { 'AC-1': 'test.log:4' },
  });
const checks = (s, red = false) =>
  certifyChecks(s, {
    head: s.head,
    results: contract.checks.map((name) => ({
      name,
      result: red && name === 'e2e' ? 'fail' : 'pass',
      evidence: `${name}.log`,
    })),
  });
const deploy = (s, overrides = {}) =>
  canDeploy(s, { path: 'develop->staging-ci', authorized: true, ciHead: s.head, ciGreen: true, ...overrides });

test('baseline is mandatory before work; freeze AC ids and full SHAs', () => {
  assert.throws(() => startRun({ contract, base: BASE, head: HEAD }), /baseline/);
  assert.throws(() => startRun({ contract, base: 'short', head: HEAD }), /full/);
  assert.equal(run().baseline.sha, BASE);
});
test('unrelated failure is deferred to register with severity/evidence; cannot start a repair for it', () => {
  const s = run();
  assert.equal(registerFinding(s, finding).decision, 'defer');
  assert.equal(s.findings[0].evidence, finding.evidence);
  assert.throws(() => beginRepair(s, ['F-1']), /Repair only/);
  assert.equal(s.repairs, 0);
});
test('real correctness/safety/required-check blocker included only with a demonstrated dependency', () => {
  for (const relation of ['correctness', 'safety', 'required-check']) {
    const s = run();
    assert.equal(registerFinding(s, { ...finding, relation }).decision, 'defer');
    assert.equal(
      registerFinding(s, {
        ...finding,
        id: 'F-2',
        relation,
        dependency: 'AC-1 cannot run safely without this minimal fix',
      }).decision,
      'fix',
    );
    beginRepair(s, ['F-2']);
    assert.equal(s.repairs, 1);
  }
});
test('stop after 2 shared repairs, including a cut-off/resume inside a repair', () => {
  let s = run();
  registerFinding(s, { ...finding, relation: 'acceptance', ac: 'AC-1' });
  beginRepair(s, ['F-1']);
  s = resumeRun(JSON.stringify(s));
  assert.equal(s.repairs, 1);
  assert.equal(s.activeRepair, 1);
  assert.throws(() => beginRepair(s, ['F-1']), /Resume the active/);
  commit(s, NEW);
  finishReassessment(s);
  beginRepair(s, ['F-1']);
  review(s, { reviewer: 'verifier', head: s.head, verdict: 'FAIL', evidence: ['still-fails.log'] });
  finishReassessment(s);
  assert.equal(s.status, 'blocked');
  s = resumeRun(JSON.stringify(s));
  assert.throws(() => beginRepair(s, ['F-1']), /STOP blocked/);
  assert.equal(s.status, 'blocked');
  assert.equal(s.blocker.head, NEW);
  assert.equal(s.blocker.options.length, 2);
  const tampered = { ...s, repairs: 0 };
  assert.throws(() => resumeRun(JSON.stringify(tampered)), /do not reset/);
});
test('stale PASS rejected after any new commit, even when old checks were green', () => {
  const s = run();
  passed(s);
  checks(s);
  assert.equal(deploy(s), true);
  commit(s, NEW);
  assert.equal(Boolean(deploy(s)), false);
  assert.throws(
    () =>
      review(s, {
        reviewer: 'verifier',
        head: HEAD,
        verdict: 'PASS',
        evidence: ['old.log'],
        acceptance: { 'AC-1': 'old.log' },
      }),
    /stale PASS/,
  );
  checks(s);
  passed(s);
  assert.equal(deploy(s), true);
});
test('no deploy on red/missing required checks, stale CI, absent UI PASS or unauthorized/manual path', () => {
  const s = run();
  passed(s);
  checks(s, true);
  assert.equal(Boolean(deploy(s)), false);
  registerFinding(s, finding); // deferring unrelated work never turns a red required check green
  assert.equal(Boolean(deploy(s)), false);
  checks(s);
  for (const overrides of [
    { authorized: false },
    { path: 'wrangler' },
    { path: 'production' },
    { ciGreen: false },
    { ciHead: BASE },
  ])
    assert.equal(Boolean(deploy(s, overrides)), false);
  s.uiRequired = true;
  assert.equal(Boolean(deploy(s)), false);
  passed(s, 'ui-critic');
  assert.equal(deploy(s), true);
});
test('AC/non-goal changes escalate, cannot silently redefine done', () => {
  const s = run();
  assert.doesNotThrow(() => assertContract(s, contract));
  assert.throws(
    () => assertContract(s, { ...contract, ac: [{ id: 'AC-1', outcome: 'Looser requirement' }] }),
    /Escalate to Rafał/,
  );
  assert.throws(() => assertContract(s, { ...contract, nonGoals: [] }), /Escalate to Rafał/);
});
test('retro without evidence rejected; missing metrics stay not recorded', () => {
  assert.throws(() => validateRetro([{ claim: '5 review rounds', value: 5 }]), /Reject retro/);
  assert.throws(() => validateRetro([{ claim: 'Everything', value: 'not recorded' }]), /Reject retro/);
  assert.equal(
    validateRetro([
      { claim: 'Outcome', source: 'https://github.com/design4pro/money-tracker.online/pull/120' },
      { claim: 'Agent cost', value: 'not recorded' },
    ]),
    true,
  );
});
test('no AC freeze while an escalate decision is open', () => {
  const start = (decisions) =>
    startRun({
      contract,
      decisions,
      base: BASE,
      head: HEAD,
      baseline: { sha: BASE, results: [{ command: 'pnpm test', result: 'pass', evidence: 'base.log' }] },
    });
  const byRafal = { by: 'Rafał', date: '2026-12-05' };
  const byDefault = { by: 'default', date: '2026-12-05' };
  assert.throws(() => start([{ id: 'D-1', class: 'escalate' }]), /Ask Rafał every open escalate/);
  assert.throws(() => start([{ id: 'D-1', class: 'escalate', resolved: null }]), /Ask Rafał every open escalate/);
  assert.throws(
    () => start([{ id: 'D-1', class: 'escalate', resolved: byDefault }]),
    /Only Rafał resolves an escalate/,
  );
  assert.throws(() => start([{ id: 'D-1', class: 'default' }]), /Resolve every default decision/);
  const resolved = [
    { id: 'D-1', class: 'escalate', resolved: byRafal },
    { id: 'D-2', class: 'default', resolved: byDefault },
  ];
  const s = start(resolved);
  assert.deepEqual(s.decisions, resolved);
  assert.notEqual(s.decisions, resolved);
  assert.deepEqual(start(undefined).decisions, []);
  assert.deepEqual(run().decisions, []);
  for (const bad of [
    null,
    'D-1',
    { id: 'D-1', class: 'default', resolved: byDefault },
    [null],
    [undefined],
    new Array(1),
    ['D-1'],
    [{ id: 'D-1', class: 'Escalate', resolved: byRafal }],
    [{ id: 'D-1', class: 'blocker', resolved: byDefault }],
    [{ id: 'D-1', resolved: byDefault }],
    [{ class: 'default', resolved: byDefault }],
    [{ id: 'd-1', class: 'default', resolved: byDefault }],
    [{ id: 'D-0', class: 'default', resolved: byDefault }],
    [{ id: 'AC-1', class: 'default', resolved: byDefault }],
    [{ id: 'D-1', class: 'escalate', resolved: { by: 'rafal', date: '2026-12-05' } }],
    [{ id: 'D-1', class: 'default', resolved: { by: 'Rafał' } }],
    [{ id: 'D-1', class: 'default', resolved: { by: 'default', date: '05.12.2026' } }],
    [{ id: 'D-1', class: 'default', resolved: { by: 'default', date: '2026-02-30' } }],
    [{ id: 'D-1', class: 'default', resolved: { by: 'default', date: '2026-13-01' } }],
    [{ id: 'D-1', class: 'default', resolved: { by: 'default', date: '2026-00-10' } }],
    [{ id: 'D-1', class: 'default', resolved: { by: 'default', date: '9999-99-99' } }],
    [{ id: 'D-1', class: 'default', resolved: { date: '2026-12-05' } }],
    [{ id: 'D-1', class: 'default', resolved: 'default' }],
    [
      { id: 'D-1', class: 'default', resolved: byDefault },
      { id: 'D-1', class: 'escalate', resolved: byRafal },
    ],
  ])
    assert.throws(() => start(bad), /decision/, JSON.stringify(bad));
});
