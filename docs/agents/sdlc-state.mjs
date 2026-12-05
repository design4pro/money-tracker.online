// Offline executable reference for SDLC.md, not an orchestrator or a replacement for CI/security controls.
import { createHash } from 'node:crypto';
const fingerprint = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sha = (s) => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);
const requireThat = (condition, message) => {
  if (!condition) throw new Error(message);
};
const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const time = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(s);
};
const isResolution = (r) => r?.constructor === Object && ['Rafał', 'default'].includes(r.by) && isDate(r.date);

// A spec decision: { id: 'D-n', class: 'escalate' | 'default', resolved?: { by: 'Rafał' | 'default', date } }.
function requireDecisions(decisions) {
  requireThat(Array.isArray(decisions), 'Pass decisions as an array of D-n items.');
  const items = Array.from(decisions);
  requireThat(
    items.every(
      (d) =>
        d?.constructor === Object &&
        typeof d.id === 'string' &&
        /^D-[1-9]\d*$/.test(d.id) &&
        ['escalate', 'default'].includes(d.class) &&
        (d.resolved == null || isResolution(d.resolved)),
    ),
    'Each decision needs a D-n id, class escalate|default and, once settled, resolved { by: Rafał|default, date }.',
  );
  requireThat(new Set(items.map((d) => d.id)).size === items.length, 'Use a unique D-n id per decision.');
  requireThat(
    items.every((d) => d.class !== 'escalate' || d.resolved != null),
    'Ask Rafał every open escalate decision before freezing AC-n.',
  );
  requireThat(
    items.every((d) => d.class !== 'escalate' || d.resolved.by === 'Rafał'),
    'Only Rafał resolves an escalate decision; ask him before freezing AC-n.',
  );
  requireThat(
    items.every((d) => d.resolved != null),
    'Resolve every default decision (by: default) before freezing AC-n.',
  );
}

export function startRun({ contract, decisions = [], base, head, baseline, uiRequired = false }) {
  requireThat(
    contract?.id &&
      contract.ac?.length &&
      contract.ac.every((a) => /^AC-\d+$/.test(a.id) && a.outcome) &&
      new Set(contract.ac.map((a) => a.id)).size === contract.ac.length &&
      Array.isArray(contract.nonGoals),
    'Freeze a contract with unique AC-n and non-goals.',
  );
  requireThat(sha(base) && sha(head), 'Pin full base/head SHA.');
  requireThat(
    baseline?.sha === base &&
      baseline.results?.length &&
      baseline.results.every((r) => r.command && ['pass', 'fail', 'blocked'].includes(r.result) && r.evidence),
    'Record baseline commands, results and evidence on the pinned base before work.',
  );
  requireDecisions(decisions);
  return {
    version: 1,
    contract: structuredClone(contract),
    fingerprint: fingerprint(contract),
    decisions: structuredClone(decisions),
    base,
    head,
    baseline: structuredClone(baseline),
    repairs: 0,
    activeRepair: null,
    history: [],
    findings: [],
    passes: {},
    checks: null,
    uiRequired,
    status: 'implement',
  };
}

export function resumeRun(json) {
  const s = JSON.parse(json);
  requireThat(
    s.version === 1 &&
      s.fingerprint === fingerprint(s.contract) &&
      sha(s.base) &&
      sha(s.head) &&
      Number.isInteger(s.repairs) &&
      s.repairs >= 0 &&
      s.repairs <= 2 &&
      s.history.filter((h) => h.event === 'repair').length === s.repairs &&
      (s.activeRepair === null || s.activeRepair === s.repairs),
    'Invalid durable run; do not reset the repair count.',
  );
  return s;
}

export function assertContract(state, proposed) {
  requireThat(
    fingerprint(proposed) === state.fingerprint,
    'Escalate to Rafał: requirement/AC/non-goal change; no silent rewrite.',
  );
}

export function registerFinding(state, finding) {
  requireThat(
    finding.evidence && finding.baseStatus && ['blocker', 'major', 'nit'].includes(finding.severity),
    'A finding needs evidence, base/head status and severity.',
  );
  const acceptance = finding.relation === 'acceptance' && state.contract.ac.some((a) => a.id === finding.ac);
  const direct = ['correctness', 'safety', 'required-check'].includes(finding.relation) && Boolean(finding.dependency);
  const decision = acceptance || direct ? 'fix' : 'defer';
  const record = {
    ...finding,
    head: state.head,
    decision,
    rationale:
      decision === 'fix' ? finding.ac || finding.dependency : 'Unrelated or unproven dependency; follow-up only.',
  };
  state.findings.push(record);
  return record;
}

export function commit(state, head) {
  requireThat(sha(head), 'Use the full new commit SHA.');
  state.head = head;
  state.passes = {};
  state.checks = null;
  if (state.status !== 'blocked') state.status = 'verify';
}

export function beginRepair(state, findingIds) {
  requireThat(state.status !== 'blocked', 'STOP blocked: retain evidence and concrete options.');
  requireThat(state.activeRepair === null, 'Resume the active repair; do not increment for its continuation.');
  if (state.repairs >= 2) {
    state.status = 'blocked';
    state.blocker = {
      head: state.head,
      findings: findingIds,
      options: ['Isolate a proven blocker in a scoped follow-up.', 'Escalate an explicit requirement change to Rafał.'],
    };
    throw new Error('STOP after 2 repairs: blocker, last SHA, evidence and concrete options; no third cycle.');
  }
  requireThat(
    findingIds.length && findingIds.every((id) => state.findings.some((f) => f.id === id && f.decision === 'fix')),
    'Repair only classified in-scope or directly blocking findings.',
  );
  state.repairs++;
  state.activeRepair = state.repairs;
  state.passes = {};
  state.checks = null;
  state.history.push({ event: 'repair', cycle: state.repairs, head: state.head, findingIds });
  state.status = 'implement';
}

export function review(state, { reviewer, head, verdict, evidence, acceptance }) {
  requireThat(state.status !== 'blocked', 'Cannot PASS a blocked run.');
  requireThat(
    ['verifier', 'ui-critic'].includes(reviewer) && head === state.head,
    'Reject stale PASS: independently recheck current head.',
  );
  requireThat(['PASS', 'FAIL'].includes(verdict) && evidence?.length, 'Review needs a verdict and source evidence.');
  if (verdict === 'PASS') {
    requireThat(
      state.contract.ac.every((a) => acceptance?.[a.id]),
      'PASS must map every AC to evidence.',
    );
    state.passes[reviewer] = { head, evidence, acceptance };
  } else {
    delete state.passes[reviewer];
  }
  state.history.push({ event: 'review', reviewer, verdict, head, evidence });
}

export function finishReassessment(state) {
  state.activeRepair = null;
  const latest = state.history.filter((h) => h.event === 'review').at(-1);
  if (
    state.repairs === 2 &&
    (state.passes.verifier?.head !== state.head || (state.uiRequired && state.passes['ui-critic']?.head !== state.head))
  ) {
    state.status = 'blocked';
    state.blocker = {
      head: state.head,
      evidence: latest?.evidence ?? ['Reassessment lacks required current-head PASS'],
      options: ['Isolate a proven blocker in a scoped follow-up.', 'Escalate an explicit requirement change to Rafał.'],
    };
  } else state.status = 'verify';
}

export function certifyChecks(state, { head, results }) {
  requireThat(
    head === state.head &&
      results?.length &&
      results.every((r) => r.name && r.evidence && ['pass', 'fail', 'blocked'].includes(r.result)),
    'Final checks need current SHA and evidence.',
  );
  requireThat(
    state.contract.checks?.length && state.contract.checks.every((name) => results.some((r) => r.name === name)),
    'Do not omit a required check.',
  );
  state.checks = { head, results };
}

export function canDeploy(state, { path, authorized, ciHead, ciGreen }) {
  return (
    state.status !== 'blocked' &&
    state.activeRepair === null &&
    path === 'develop->staging-ci' &&
    authorized === true &&
    ciHead === state.head &&
    ciGreen === true &&
    state.passes.verifier?.head === state.head &&
    (!state.uiRequired || state.passes['ui-critic']?.head === state.head) &&
    state.checks?.head === state.head &&
    state.contract.checks.every((name) => state.checks.results.some((r) => r.name === name && r.result === 'pass'))
  );
}

export function validateRetro(claims) {
  requireThat(
    claims?.length &&
      claims.every(
        (c) =>
          c.claim &&
          (c.value === 'not recorded' || (c.source && /https:\/\/github\.com\/|[0-9a-f]{40}/.test(c.source))),
      ) &&
      claims.some((c) => c.source),
    'Reject retro without linked PR/run/commit evidence; missing facts are not recorded.',
  );
  return true;
}
