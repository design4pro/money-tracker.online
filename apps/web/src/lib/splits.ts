import Big from 'big.js';

/** What is left of `total` after the typed amounts; unparseable entries count as zero. Both are decimal strings. */
export function splitRemainder(total: string, amounts: string[]): string {
  const sum = amounts.reduce((acc, value) => {
    try {
      return acc.plus(value.trim() === '' ? 0 : value);
    } catch {
      return acc;
    }
  }, new Big(0));
  return new Big(total).minus(sum).toFixed();
}
