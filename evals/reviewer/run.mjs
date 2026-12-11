// `pnpm eval:reviewer`: parses the flags and prints the report of `runEval`.
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { runEval } from './eval.mjs';

try {
  const { values } = parseArgs({
    // pnpm passes a literal `--` through to the script.
    args: process.argv.slice(2).filter((a) => a !== '--'),
    options: {
      set: { type: 'string' },
      case: { type: 'string' },
      runs: { type: 'string' },
      jobs: { type: 'string' },
      model: { type: 'string' },
      reviewer: { type: 'string' },
      'timeout-ms': { type: 'string' },
    },
  });
  const number = (value) => (value === undefined ? undefined : Number(value));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = join(dirname(fileURLToPath(import.meta.url)), 'runs', stamp);
  const { report, ok } = await runEval({
    set: values.set,
    caseId: values.case,
    runs: number(values.runs),
    jobs: number(values.jobs),
    model: values.model,
    reviewerPath: values.reviewer && resolve(values.reviewer),
    timeoutMs: number(values['timeout-ms']),
    outDir,
  });
  console.log(`${report}\nanswers: ${outDir}`);
  process.exitCode = ok ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
