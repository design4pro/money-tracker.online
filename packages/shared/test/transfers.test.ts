import { describe, expect, it } from 'vitest';

import { updateTransferBody } from '../src/transfers';

describe('updateTransferBody', () => {
  it('accepts any single field and a cleared note', () => {
    expect(updateTransferBody.safeParse({ fromAmount: '12.5' }).success).toBe(true);
    expect(updateTransferBody.safeParse({ note: null }).success).toBe(true);
    expect(updateTransferBody.safeParse({ time: '2026-01-10T12:00:00.000Z' }).success).toBe(true);
  });

  it('refuses an empty body, the same account twice and malformed money', () => {
    expect(updateTransferBody.safeParse({}).success).toBe(false);
    expect(updateTransferBody.safeParse({ fromAccountId: 'a', toAccountId: 'a' }).success).toBe(false);
    for (const amount of ['-1', '1e3', '1.', 'abc', '1234567890123456789']) {
      expect(updateTransferBody.safeParse({ fromAmount: amount }).success, amount).toBe(false);
    }
  });
});
