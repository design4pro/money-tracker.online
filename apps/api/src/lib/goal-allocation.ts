import Big from 'big.js';

export interface GoalLink {
  goalId: string;
  accountId: string;
  /** Percent of what is left after fixed amounts; null for a fixed link. */
  sharePercent: string | null;
  /** Taken from the balance first; null for a share link. */
  fixedAmount: string | null;
}

/**
 * Splits each account's balance between the goals that link it. Fixed amounts come out first, in the order the
 * links are given, each capped by what is left; the remainder is then split by share. A negative balance backs nothing.
 * Returns the backed amount per `goalId` and `accountId`.
 */
export function allocateBalances(balances: ReadonlyMap<string, string>, links: readonly GoalLink[]) {
  const backed = new Map<string, Big>();
  const key = (link: GoalLink) => `${link.goalId}|${link.accountId}`;
  const accountIds = new Set(links.map((link) => link.accountId));

  for (const accountId of accountIds) {
    const own = links.filter((link) => link.accountId === accountId);
    let left = Big(balances.get(accountId) ?? '0');
    if (left.lt(0)) left = Big(0);

    for (const link of own.filter((l) => l.fixedAmount !== null)) {
      const taken = Big(link.fixedAmount!).lt(left) ? Big(link.fixedAmount!) : left;
      backed.set(key(link), taken);
      left = left.minus(taken);
    }
    for (const link of own.filter((l) => l.sharePercent !== null)) {
      backed.set(key(link), left.times(link.sharePercent!).div(100));
    }
  }
  return backed;
}
