// Builds the Playwright call for `pnpm e2e:web`, `pnpm e2e:site` and `pnpm e2e:web:burn-in`, and for the CI job that
// repeats changed web specs, so the spec escaping and the burn-in flags live in one place.

const BURN_IN = ['--repeat-each=5', '--retries=0'];

/**
 * The regular expression Playwright takes as a spec filter for one file. Playwright reads each argument as a regular
 * expression matched against the absolute path, so a path is cut to the part under the app, anchored at a directory
 * boundary and at the end, and every special character is escaped.
 */
export function specPattern(target, file) {
  const marker = `apps/${target}/`;
  const at = file.lastIndexOf(marker);
  const relative = at === -1 ? file.replace(/^\.\//, '') : file.slice(at + marker.length);
  return `/${relative.replace(/[\][\\.*^$+?(){}|]/g, '\\$&')}$`;
}

/** Splits arguments into spec files and Playwright options; everything after a bare `--` is an option. */
export function parseArgs(argv) {
  const specs = [];
  const rest = [];
  const split = argv.indexOf('--');
  for (const arg of split === -1 ? argv : argv.slice(0, split)) (arg.startsWith('-') ? rest : specs).push(arg);
  if (split !== -1) rest.push(...argv.slice(split + 1));
  return { specs, rest };
}

/** The arguments for `pnpm` that run the e2e script of `target` ('web' or 'site'). */
export function playwrightArgs({ target, specs, rest, burnIn = false }) {
  if (burnIn && specs.length === 0)
    throw new Error('A burn-in needs at least one spec file; it would repeat the whole suite.');
  return [
    '-F',
    `@mt/${target}`,
    'e2e',
    ...specs.map((spec) => specPattern(target, spec)),
    ...(burnIn ? BURN_IN : []),
    ...rest,
  ];
}
