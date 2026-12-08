import { getRepoFigures, type RepoFiguresOptions } from './repo-figures.ts';

const MODULE = 'virtual:repo-figures';
const RESOLVED = `\0${MODULE}`;

/**
 * A Vite plugin that serves `virtual:repo-figures`. It reads the figures while the site is built (once per build or
 * dev server run) and writes them into the module as a constant, so the Worker holds neither the request nor the token.
 */
export function repoFiguresPlugin(repo: string, options?: RepoFiguresOptions) {
  let code: Promise<string> | undefined;
  return {
    name: 'repo-figures',
    resolveId: (id: string) => (id === MODULE ? RESOLVED : undefined),
    load(id: string) {
      if (id !== RESOLVED) return undefined;
      code ??= getRepoFigures(repo, options).then((figures) => `export const figures = ${JSON.stringify(figures)};`);
      return code;
    },
  };
}
