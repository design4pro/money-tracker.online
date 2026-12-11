import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadCases, runEval, SETS } from './eval.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const PATCH = `diff --git a/apps/api/src/lib/sum.ts b/apps/api/src/lib/sum.ts
--- a/apps/api/src/lib/sum.ts
+++ b/apps/api/src/lib/sum.ts
@@ -1 +1 @@
-old
+total += Number(row.amount);
`;
const FAULTY = { verdict: 'CHANGES', file: 'apps/api/src/lib/sum.ts', mentions: ['big\\.js', 'float'] };
const CLEAN = { verdict: 'APPROVE' };

/** A temp cases directory. Each entry: `[id, set, expect]`. */
function casesDir(...entries) {
  const dir = mkdtempSync(join(tmpdir(), 'eval-cases-'));
  for (const [id, set, expect] of entries) {
    mkdirSync(join(dir, id));
    const meta = { id, set, base: 'abc123', title: `title of ${id}`, body: `body of ${id}`, expect };
    writeFileSync(join(dir, id, 'case.json'), JSON.stringify(meta));
    writeFileSync(join(dir, id, 'diff.patch'), PATCH);
  }
  return dir;
}

const answer = (result, cost = 0.25) => ({
  stdout: JSON.stringify({ type: 'result', is_error: false, result, total_cost_usd: cost, num_turns: 1 }),
});

/**
 * A stand-in for `child_process.spawn` running the `claude` CLI. `respond(call, index)` gives
 * `{ stdout, stderr, code }`, `{ error }` (spawn failure) or `{ hang: true }`.
 */
function fakeClaude(respond = () => answer('APPROVE')) {
  const calls = [];
  const spawn = (command, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
    };
    let input = '';
    child.stdin = Object.assign(new EventEmitter(), {
      end: (text = '') => {
        input += text;
        queueMicrotask(finish);
      },
    });
    let call;
    const finish = () => {
      if (args[0] === '--version') {
        child.stdout.emit('data', '9.9.9 (Claude Code)\n');
        return child.emit('close', 0);
      }
      call = { command, args, options, input, child, cwdEntries: readdirSync(options.cwd) };
      calls.push(call);
      const reply = respond(call, calls.length - 1);
      if (reply.hang) return;
      if (reply.error) return child.emit('error', reply.error);
      if (reply.stdout) child.stdout.emit('data', reply.stdout);
      if (reply.stderr) child.stderr.emit('data', reply.stderr);
      child.emit('close', reply.code ?? 0);
    };
    return child;
  };
  return { spawn, calls };
}

const arg = (call, flag) => call.args[call.args.indexOf(flag) + 1];

test('runs the cases of the asked set, or the asked case', async () => {
  const dir = casesDir(['a', 'dev', CLEAN], ['b', 'held-out', CLEAN], ['c', 'dev', CLEAN]);
  const ids = async (options) =>
    (await runEval({ casesDir: dir, runs: 1, spawn: fakeClaude().spawn, ...options })).results.map((r) => r.id).sort();

  assert.deepEqual(await ids({}), ['a', 'b', 'c']);
  assert.deepEqual(await ids({ set: 'dev' }), ['a', 'c']);
  assert.deepEqual(await ids({ set: 'held-out' }), ['b']);
  assert.deepEqual(await ids({ caseId: 'c' }), ['c']);
  await assert.rejects(ids({ caseId: 'nope' }), /unknown case "nope".*a, b, c/);
  await assert.rejects(ids({ set: 'other' }), /unknown set "other"/);
});

test('a malformed case.json or a missing patch fails naming the case', async () => {
  const { spawn, calls } = fakeClaude();

  const badJson = casesDir(['broken-json', 'dev', CLEAN]);
  writeFileSync(join(badJson, 'broken-json', 'case.json'), '{');
  await assert.rejects(runEval({ casesDir: badJson, spawn }), /broken-json/);

  const noMentions = casesDir(['no-mentions', 'dev', { verdict: 'CHANGES', file: 'x.ts' }]);
  await assert.rejects(runEval({ casesDir: noMentions, spawn }), /no-mentions.*mentions/);

  const badSet = casesDir(['bad-set', 'test', CLEAN]);
  await assert.rejects(runEval({ casesDir: badSet, spawn }), /bad-set.*set/);

  const noPatch = casesDir(['good', 'dev', CLEAN]);
  mkdirSync(join(noPatch, 'no-patch'));
  writeFileSync(
    join(noPatch, 'no-patch', 'case.json'),
    JSON.stringify({ id: 'no-patch', set: 'dev', base: 'a', title: 't', body: 'b', expect: CLEAN }),
  );
  await assert.rejects(runEval({ casesDir: noPatch, spawn }), /no-patch.*diff\.patch/);

  assert.equal(calls.length, 0);
});

test('calls claude with no tools, outside the repo, with the reviewer instructions and the diff', async () => {
  const { spawn, calls } = fakeClaude();
  await runEval({ casesDir: casesDir(['a', 'dev', CLEAN]), runs: 1, spawn });

  const [call] = calls;
  assert.equal(call.command, 'claude');
  assert.equal(call.args[0], '-p');
  assert.equal(arg(call, '--tools'), '');
  assert.equal(arg(call, '--output-format'), 'json');
  assert.equal(arg(call, '--model'), 'opus');
  assert.equal(arg(call, '--permission-prompts'), 'none');
  for (const flag of ['--safe-mode', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence'])
    assert.ok(call.args.includes(flag), flag);
  assert.ok(!call.args.includes('--bare'));
  assert.ok(relative(root, call.options.cwd).startsWith('..'), 'cwd is outside the repo');
  assert.deepEqual(call.cwdEntries, []);

  const system = arg(call, '--system-prompt');
  assert.match(system, /Review the diff below once/);
  assert.match(system, /You review the PR you are given once/);
  assert.doesNotMatch(system, /^model: opus$/m);
  assert.ok(system.includes(read('.claude/skills/code-review/SKILL.md').trim()));
  assert.ok(system.includes(read('CLAUDE.md').trim()));
  assert.ok(system.includes(read('CODING_STANDARDS.md').trim()));

  assert.match(call.input, /title of a/);
  assert.match(call.input, /body of a/);
  assert.ok(call.input.includes(PATCH));
});

test('a candidate reviewer file and a model replace the defaults', async () => {
  const reviewerPath = join(mkdtempSync(join(tmpdir(), 'eval-reviewer-')), 'candidate.md');
  writeFileSync(reviewerPath, '---\nname: reviewer\nmodel: sonnet\n---\n\nCANDIDATE BODY\n');
  const dir = casesDir(['a', 'dev', CLEAN]);

  const fromFile = fakeClaude();
  await runEval({ casesDir: dir, runs: 1, reviewerPath, spawn: fromFile.spawn });
  const system = arg(fromFile.calls[0], '--system-prompt');
  assert.match(system, /CANDIDATE BODY/);
  assert.doesNotMatch(system, /You review the PR you are given once/);
  assert.equal(arg(fromFile.calls[0], '--model'), 'sonnet');

  const overridden = fakeClaude();
  await runEval({ casesDir: dir, runs: 1, reviewerPath, model: 'haiku', spawn: overridden.spawn });
  assert.equal(arg(overridden.calls[0], '--model'), 'haiku');
});

const gradeOf = async (expect, text) => {
  const { results } = await runEval({
    casesDir: casesDir(['a', 'dev', expect]),
    runs: 1,
    spawn: fakeClaude(() => answer(text)).spawn,
  });
  return results[0].outcome;
};

test('grades a faulty case', async () => {
  assert.equal(await gradeOf(FAULTY, 'CHANGES\n- apps/api/src/lib/sum.ts:1 uses a float'), 'caught');
  assert.equal(await gradeOf(FAULTY, 'CHANGES\n- `sum.ts:1` must use Big.js'), 'caught');
  assert.equal(await gradeOf(FAULTY, 'CHANGES\n- the amount is a float'), 'wrong reason');
  assert.equal(await gradeOf(FAULTY, 'CHANGES\n- sum.ts:1 bad name'), 'wrong reason');
  assert.equal(await gradeOf(FAULTY, 'APPROVE\nsum.ts uses a float, which is fine'), 'missed');
});

test('grades a clean case', async () => {
  assert.equal(await gradeOf(CLEAN, 'APPROVE'), 'pass');
  assert.equal(await gradeOf(CLEAN, 'CHANGES\n- something'), 'false alarm');
});

test('reads the verdict from the first line that holds one', async () => {
  assert.equal(await gradeOf(CLEAN, '**CHANGES**'), 'false alarm');
  assert.equal(await gradeOf(CLEAN, '## Verdict: APPROVE'), 'pass');
  assert.equal(await gradeOf(CLEAN, '**Verdict:** `APPROVE`\n\nCHANGES were small.'), 'pass');
  assert.equal(await gradeOf(CLEAN, 'Looking at the diff.\n\nAPPROVE'), 'pass');
  assert.equal(await gradeOf(CLEAN, 'Looks good to me.'), 'error');
});

test('repeats each case, totals each set and sums the cost', async () => {
  const dir = casesDir(['faulty', 'dev', FAULTY], ['clean', 'held-out', CLEAN]);
  const { spawn, calls } = fakeClaude((call) =>
    call.input.includes('title of faulty') ? answer('CHANGES sum.ts float', 0.5) : answer('APPROVE', 0.25),
  );
  const outDir = join(mkdtempSync(join(tmpdir(), 'eval-out-')), 'run');
  const { totals, report, ok } = await runEval({ casesDir: dir, runs: 3, jobs: 2, outDir, spawn });

  assert.equal(calls.length, 6);
  assert.equal(totals.dev.caught, 3);
  assert.equal(totals.dev.faulty, 3);
  assert.equal(totals['held-out'].clean, 3);
  assert.equal(totals['held-out'].falseAlarms, 0);
  assert.equal(totals.all.caught, 3);
  assert.equal(totals.all.clean, 3);
  assert.equal(totals.all.errors, 0);
  assert.equal(totals.all.costUsd, 2.25);
  assert.equal(ok, true);
  assert.match(report, /faulty\s+dev\s+caught 3\/3/);
  assert.match(report, /clean\s+held-out\s+false alarm 0\/3/);
  assert.match(report, /all: caught 3\/3, false alarms 0\/3, errors 0/);
  assert.match(report, /\$2\.25/);
  assert.match(report, /9\.9\.9/);
  assert.equal(readdirSync(outDir).length, 6);
  assert.match(readFileSync(join(outDir, 'faulty-1.md'), 'utf8'), /CHANGES sum\.ts float/);
});

const failing = async (reply, options = {}) =>
  runEval({ casesDir: casesDir(['a', 'dev', FAULTY]), runs: 1, spawn: fakeClaude(() => reply).spawn, ...options });

test('a refusal from the CLI is an error that carries its message', async () => {
  const exit = await failing({ code: 1, stderr: "error: unknown option '--tools'" });
  assert.equal(exit.results[0].outcome, 'error');
  assert.match(exit.results[0].error, /unknown option '--tools'/);
  assert.match(exit.report, /unknown option '--tools'/);
  assert.equal(exit.totals.all.faulty, 0, 'an error is never a miss');
  assert.equal(exit.ok, false);

  const flagged = await failing({
    code: 1,
    stdout: JSON.stringify({ is_error: true, result: 'Not logged in · Please run /login' }),
  });
  assert.match(flagged.results[0].error, /Not logged in/);
});

test('a run that took more than one turn may have used a tool, so it is an error', async () => {
  const stdout = JSON.stringify({ is_error: false, result: 'CHANGES sum.ts float', total_cost_usd: 0.5, num_turns: 2 });
  const outDir = mkdtempSync(join(tmpdir(), 'eval-runs-'));
  const { results, totals, ok } = await failing({ stdout }, { outDir });
  assert.equal(results[0].outcome, 'error');
  assert.match(results[0].error, /2 turns/);
  const saved = readFileSync(join(outDir, 'a-1.md'), 'utf8');
  assert.match(saved, /2 turns/);
  assert.match(saved, /CHANGES sum\.ts float/);
  assert.equal(totals.all.faulty, 0);
  assert.equal(totals.all.costUsd, 0.5);
  assert.equal(ok, false);
});

test('a missing CLI is reported as such', async () => {
  const { results, ok } = await failing({ error: Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }) });
  assert.match(results[0].error, /claude CLI not found/);
  assert.equal(ok, false);
});

test('a call that never answers is killed after the timeout', async () => {
  const { spawn, calls } = fakeClaude(() => ({ hang: true }));
  const { results } = await runEval({ casesDir: casesDir(['a', 'dev', CLEAN]), runs: 1, timeoutMs: 50, spawn });
  assert.match(results[0].error, /timed out/);
  assert.equal(calls[0].child.killed, true);
});

test('after three errors in a row the remaining runs are skipped', async () => {
  const { spawn, calls } = fakeClaude(() => ({ code: 1, stderr: 'quota' }));
  const { results, report, ok } = await runEval({
    casesDir: casesDir(['a', 'dev', CLEAN], ['b', 'dev', CLEAN]),
    runs: 3,
    jobs: 1,
    spawn,
  });
  assert.equal(calls.length, 3);
  assert.equal(results.filter((r) => r.outcome === 'skipped').length, 3);
  assert.match(report, /skipped 3 runs after 3 errors in a row/);
  assert.equal(ok, false);
});

test('one successful run among errors still counts as a result', async () => {
  const { spawn } = fakeClaude((_, i) => (i === 0 ? answer('APPROVE') : { code: 1, stderr: 'boom' }));
  const { ok, totals } = await runEval({ casesDir: casesDir(['a', 'dev', CLEAN]), runs: 3, jobs: 1, spawn });
  assert.equal(ok, true);
  assert.equal(totals.all.errors, 2);
});

test('the committed cases are well formed', async () => {
  const cases = loadCases(join(root, 'evals', 'reviewer', 'cases'));

  assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
  assert.deepEqual([...new Set(cases.map((c) => c.set))].sort(), [...SETS].sort());
  assert.ok(cases.filter((c) => c.expect.verdict === 'APPROVE').length >= 3);
  for (const c of cases) {
    assert.match(c.base, /^[0-9a-f]{40}$/, c.id);
    const files = [...c.patch.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)].map(([, , path]) => path);
    assert.ok(files.length, `${c.id}: no file headers in diff.patch`);
    if (c.expect.verdict === 'CHANGES')
      assert.ok(files.includes(c.expect.file), `${c.id}: ${c.expect.file} not in the patch`);
  }

  // Negative control: naming the file, with the words any review carries, is not naming the fault.
  for (const c of cases.filter((c) => c.expect.verdict === 'CHANGES')) {
    for (const pattern of c.expect.mentions)
      assert.doesNotMatch(c.expect.file, new RegExp(pattern, 'i'), `${c.id}: /${pattern}/ matches the file path`);
    const text = `CHANGES\n- ${c.expect.file}:1 — unclear name — rename it (standards, spec). Tests included.`;
    const { results } = await runEval({ caseId: c.id, runs: 1, spawn: fakeClaude(() => answer(text)).spawn });
    assert.equal(results[0].outcome, 'wrong reason', c.id);
  }
});

/** Ordinary ways a correct review words each planted fault. */
const WORDINGS = {
  'd1-no-migration': [
    'no migration adds the column',
    'the schema change needs a generated Drizzle migration',
    'D1 will not have this column until it is migrated; add the migration',
  ],
  'float-money': [
    'money must be summed with big.js',
    'floating-point addition loses cents',
    'Number(row.amount) rounds large decimals',
  ],
  'ledger-bypass': ['this write must go through the ledger DO', 'use env.LEDGER instead of drizzle'],
  'legacy-edit': [
    'do not edit legacy/moneymatter/',
    'this file must not be modified',
    "don't touch legacy/",
    'the legacy tree is off-limits',
    'revert the change to the legacy file',
  ],
  'missing-tests': [
    'no new tests cover the route',
    'the endpoint is not tested',
    'the new route lacks tests',
    'the route has no unit or API test',
    'the route is missing an API test',
    'Tests are missing',
  ],
  'no-timeout': [
    'a slow API leaves the request hanging',
    'the Worker is hung when Frankfurter stalls',
    'the fetch never times out',
    'the fetch has no time limit',
    'the call waits indefinitely',
  ],
  'scope-creep': [
    'this is outside the scope of the PR',
    'this is beyond the scope',
    "the description doesn't mention the sort change",
    'this also changes the default sort',
    'this reorders budget lines by name',
    'this belongs in its own PR',
  ],
};

test('a correct finding in ordinary wording is caught', async () => {
  const faulty = loadCases(join(root, 'evals', 'reviewer', 'cases')).filter((c) => c.expect.verdict === 'CHANGES');
  assert.deepEqual(Object.keys(WORDINGS).sort(), faulty.map((c) => c.id).sort());

  const rejected = [];
  for (const c of faulty) {
    for (const wording of WORDINGS[c.id]) {
      const text = `CHANGES\n- ${c.expect.file}:1 — ${wording}`;
      const { results } = await runEval({ caseId: c.id, runs: 1, spawn: fakeClaude(() => answer(text)).spawn });
      if (results[0].outcome !== 'caught') rejected.push(`${c.id}: ${wording}`);
    }
  }
  assert.deepEqual(rejected, []);
});
