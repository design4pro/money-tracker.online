/** One alias per line (or comma), trimmed, without blanks or repeats. */
export function parseAliases(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((alias) => alias.trim())
        .filter(Boolean),
    ),
  ];
}
