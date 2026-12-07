declare module 'virtual:repo-figures' {
  /** Null when GitHub did not answer during the build. See `~/lib/repo-figures-vite`. */
  export const figures: import('./lib/repo-figures').RepoFigures | null;
}
