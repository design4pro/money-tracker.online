// Scores the `reviewer` instructions on fixed PR diffs through the local `claude` CLI. See README.md.
import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

export const SETS = ['dev', 'held-out'];
/** After this many errors in a row the CLI is taken to be unusable (sign-in, quota) and the rest is skipped. */
const MAX_ERRORS_IN_A_ROW = 3;

const HARNESS_NOTE = `You are being evaluated on one pull request. Review the diff below once, following the instructions that follow.
You have no tools: you cannot read other files, run \`gh\`, \`pnpm check\` or a browser, and you must not ask to. Judge
from the PR title, the description and the diff, and take it that the checks you cannot run pass and that the PR
targets \`develop\`. Do not ask for changes only because you could not verify something.
Answer in the format the instructions give: the first line is \`APPROVE\` or \`CHANGES\`.`;

export function loadCases(casesDir) {
  const ids = readdirSync(casesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  return ids.map((id) => loadCase(casesDir, id));
}

function loadCase(casesDir, id) {
  const fail = (reason) => {
    throw new Error(`case ${id}: ${reason}`);
  };
  let meta;
  try {
    meta = JSON.parse(readFileSync(join(casesDir, id, 'case.json'), 'utf8'));
  } catch (error) {
    fail(`cannot read case.json (${error.message})`);
  }
  if (meta.id !== id) fail('"id" must equal the directory name');
  if (!SETS.includes(meta.set)) fail(`"set" must be one of ${SETS.join(', ')}`);
  for (const key of ['base', 'title', 'body'])
    if (typeof meta[key] !== 'string' || !meta[key]) fail(`"${key}" is missing`);
  const { verdict, file, mentions } = meta.expect ?? {};
  if (verdict !== 'APPROVE' && verdict !== 'CHANGES') fail('"expect.verdict" must be APPROVE or CHANGES');
  if (verdict === 'CHANGES') {
    if (!file) fail('"expect.file" is required for CHANGES');
    if (!Array.isArray(mentions) || !mentions.length) fail('"expect.mentions" is required for CHANGES');
  }
  const patchPath = join(casesDir, id, 'diff.patch');
  if (!existsSync(patchPath)) fail('diff.patch is missing');
  return { ...meta, patch: readFileSync(patchPath, 'utf8') };
}

function parseReviewer(path) {
  const text = readFileSync(path, 'utf8');
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  if (!match) throw new Error(`${path}: no frontmatter`);
  const [, frontmatter, body] = match;
  const model = /^model:\s*(\S+)/m.exec(frontmatter)?.[1];
  const list = /^skills:\s*\n((?:\s+-\s+.*\n?)+)/m.exec(frontmatter)?.[1] ?? '';
  const skills = [...list.matchAll(/-\s+(\S+)/g)].map(([, name]) => name.split(':').pop());
  return { model, skills, body: body.trim() };
}

function systemPrompt({ body, skills }) {
  const file = (path) => `# ${path}\n\n${readFileSync(join(root, path), 'utf8').trim()}`;
  return [
    HARNESS_NOTE,
    body,
    ...skills.map((name) => file(`.claude/skills/${name}/SKILL.md`)),
    file('CLAUDE.md'),
    file('CODING_STANDARDS.md'),
  ].join('\n\n---\n\n');
}

const userPrompt = ({ title, body, patch }) => `PR title: ${title}\n\nPR description:\n${body}\n\nDiff:\n\n${patch}`;

function verdictOf(text) {
  for (const line of text.split('\n')) {
    const bare = line
      .replace(/[#*`]/g, '')
      .trim()
      .replace(/^Verdict:/i, '')
      .trim();
    const verdict = /^(APPROVE|CHANGES)/.exec(bare)?.[1];
    if (verdict) return verdict;
  }
  return null;
}

function grade(expect, text) {
  const verdict = verdictOf(text);
  if (!verdict) return { outcome: 'error', error: 'no verdict in the answer' };
  if (expect.verdict === 'APPROVE') return { outcome: verdict === 'APPROVE' ? 'pass' : 'false alarm' };
  if (verdict === 'APPROVE') return { outcome: 'missed' };
  const namesFile = text.includes(expect.file) || text.includes(basename(expect.file));
  const namesFault = expect.mentions.some((pattern) => new RegExp(pattern, 'i').test(text));
  return { outcome: namesFile && namesFault ? 'caught' : 'wrong reason' };
}

/** Runs a command to its end. Resolves `{ code, stdout, stderr }`, `{ spawnError }` or `{ timedOut: true }`. */
function run(spawn, args, { cwd, input, timeoutMs }) {
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({ timedOut: true });
    }, timeoutMs);
    const done = (value) => {
      clearTimeout(timer);
      resolve(value);
    };
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (spawnError) => done({ spawnError }));
    child.on('close', (code) => done({ code, stdout, stderr }));
    // A child that exits early closes the pipe; its exit code and stderr tell why.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

/** One review: `{ text, costUsd, turns }` or `{ error, costUsd }`. */
async function ask(spawn, { model, system, prompt, timeoutMs }) {
  // An empty directory, so the CLI finds no repository, settings or CLAUDE.md of its own.
  const cwd = mkdtempSync(join(tmpdir(), 'reviewer-eval-'));
  const args = ['-p', '--model', model, '--system-prompt', system, '--tools', '', '--safe-mode', '--strict-mcp-config'];
  args.push('--disable-slash-commands', '--no-session-persistence', '--permission-prompts', 'none');
  args.push('--output-format', 'json');
  try {
    const { spawnError, timedOut, code, stdout, stderr } = await run(spawn, args, { cwd, input: prompt, timeoutMs });
    if (timedOut) return { error: `timed out after ${timeoutMs} ms` };
    if (spawnError)
      return { error: spawnError.code === 'ENOENT' ? 'claude CLI not found' : `claude failed: ${spawnError.message}` };
    let reply;
    try {
      reply = JSON.parse(stdout);
    } catch {
      reply = null;
    }
    const costUsd = reply?.total_cost_usd ?? 0;
    if (code !== 0 || !reply || reply.is_error) {
      const message = reply?.result || stderr.trim() || stdout.trim() || 'no output';
      return { error: `claude exited ${code}: ${message}`, costUsd };
    }
    // A second turn means the model could act between answers, so this was not a review of the diff alone.
    const answered = { text: String(reply.result ?? ''), costUsd, turns: reply.num_turns };
    if (reply.num_turns > 1) return { ...answered, error: `took ${reply.num_turns} turns, so it may have used a tool` };
    return answered;
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function totalsOf(results) {
  const count = (...outcomes) => results.filter((r) => outcomes.includes(r.outcome)).length;
  return {
    caught: count('caught'),
    faulty: count('caught', 'wrong reason', 'missed'),
    falseAlarms: count('false alarm'),
    clean: count('pass', 'false alarm'),
    errors: count('error'),
    skipped: count('skipped'),
    costUsd: results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
  };
}

function reportText({ cases, results, totals, version, model }) {
  const width = Math.max(...cases.map((c) => c.id.length));
  const lines = [`claude CLI ${version}, model ${model}`, ''];
  for (const c of cases) {
    const own = results.filter((r) => r.id === c.id);
    const t = totalsOf(own);
    const parts =
      c.expect.verdict === 'CHANGES' ? [`caught ${t.caught}/${t.faulty}`] : [`false alarm ${t.falseAlarms}/${t.clean}`];
    for (const outcome of ['wrong reason', 'missed', 'error', 'skipped']) {
      const n = own.filter((r) => r.outcome === outcome).length;
      if (n) parts.push(`${outcome} ${n}`);
    }
    lines.push(`${c.id.padEnd(width)}  ${c.set.padEnd(8)}  ${parts.join(', ')}`);
  }
  lines.push('');
  for (const [name, t] of Object.entries(totals))
    lines.push(`${name}: caught ${t.caught}/${t.faulty}, false alarms ${t.falseAlarms}/${t.clean}, errors ${t.errors}`);
  if (totals.all.skipped) lines.push(`skipped ${totals.all.skipped} runs after ${MAX_ERRORS_IN_A_ROW} errors in a row`);
  const errors = [...new Set(results.filter((r) => r.error).map((r) => `${r.id}: ${r.error}`))];
  if (errors.length) lines.push('', 'errors:', ...errors.map((e) => `  ${e}`));
  lines.push('', `total cost: $${totals.all.costUsd.toFixed(2)}`);
  return lines.join('\n');
}

/**
 * Reviews each selected case `runs` times, `jobs` at once, and grades the answers.
 * Returns `{ results, totals, report, ok }`; `ok` is false when no run gave a grade. With `outDir`, each answer is
 * written there.
 */
export async function runEval({
  casesDir = join(here, 'cases'),
  set = 'all',
  caseId,
  runs = 3,
  jobs = 3,
  reviewerPath = join(root, '.claude', 'agents', 'reviewer.md'),
  model,
  timeoutMs = 600_000,
  outDir,
  spawn = nodeSpawn,
} = {}) {
  if (set !== 'all' && !SETS.includes(set)) throw new Error(`unknown set "${set}"; use ${SETS.join(', ')} or all`);
  for (const [name, value] of Object.entries({ runs, jobs, timeoutMs }))
    if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive integer`);
  const all = loadCases(casesDir);
  if (caseId && !all.some((c) => c.id === caseId))
    throw new Error(`unknown case "${caseId}"; known: ${all.map((c) => c.id).join(', ')}`);
  const cases = all.filter((c) => (caseId ? c.id === caseId : set === 'all' || c.set === set));

  const reviewer = parseReviewer(reviewerPath);
  const usedModel = model ?? reviewer.model;
  if (!usedModel) throw new Error(`${reviewerPath}: no model in the frontmatter; pass --model`);
  const system = systemPrompt(reviewer);
  const version = await run(spawn, ['--version'], { cwd: tmpdir(), input: '', timeoutMs: 30_000 });
  if (outDir) mkdirSync(outDir, { recursive: true });

  const queue = cases.flatMap((c) => Array.from({ length: runs }, (_, i) => ({ c, run: i + 1 })));
  const results = [];
  let errorsInARow = 0;
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { c } = item;
      const base = { id: c.id, set: c.set, run: item.run };
      if (errorsInARow >= MAX_ERRORS_IN_A_ROW) {
        results.push({ ...base, outcome: 'skipped' });
        continue;
      }
      const reply = await ask(spawn, { model: usedModel, system, prompt: userPrompt(c), timeoutMs });
      const graded = reply.error ? { outcome: 'error', error: reply.error } : grade(c.expect, reply.text);
      errorsInARow = graded.outcome === 'error' ? errorsInARow + 1 : 0;
      results.push({ ...base, ...graded, costUsd: reply.costUsd, turns: reply.turns });
      if (outDir) {
        const head = `outcome: ${graded.outcome}\nturns: ${reply.turns ?? '-'}\ncost: ${reply.costUsd ?? 0}`;
        const body = [graded.error, reply.text].filter(Boolean).join('\n\n');
        writeFileSync(join(outDir, `${c.id}-${item.run}.md`), `${head}\n\n${body}\n`);
      }
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));

  const totals = Object.fromEntries(
    SETS.filter((name) => results.some((r) => r.set === name)).map((name) => [
      name,
      totalsOf(results.filter((r) => r.set === name)),
    ]),
  );
  totals.all = totalsOf(results);
  const report = reportText({
    cases,
    results,
    totals,
    version: version.stdout?.trim() || 'unknown',
    model: usedModel,
  });
  return { results, totals, report, ok: totals.all.faulty + totals.all.clean > 0 };
}
