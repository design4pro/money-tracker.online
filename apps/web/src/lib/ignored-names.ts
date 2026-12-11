import type { PayeeDto } from '@mt/shared';

/**
 * What "Delete and ignore" puts on the ignored list: the payee's name, then its aliases. The list compares names without
 * regard to case or surrounding spaces, so spellings that differ only in those are one name.
 */
export function namesToIgnore({ name, aliases }: Pick<PayeeDto, 'name' | 'aliases'>): string[] {
  const names = new Map<string, string>();
  for (const spelling of [name, ...aliases]) {
    const key = spelling.trim().toLowerCase();
    if (!names.has(key)) names.set(key, spelling);
  }
  return [...names.values()];
}
