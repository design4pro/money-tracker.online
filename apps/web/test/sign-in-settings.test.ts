import { describe, expect, it, vi } from 'vitest';
import { loadSignInSettings } from '~/lib/sign-in-settings';

const features = { emailVerification: false, google: true, github: false };
const accounts = [{ id: 'a1', providerId: 'credential', accountId: 'u1' }];
const passkeys = [{ id: 'pk1', name: 'Chrome on Mac', createdAt: '2026-12-08T10:00:00.000Z' }];

const readers = () => ({
  features: vi.fn(async () => features),
  accounts: vi.fn(async () => accounts),
  passkeys: vi.fn(async () => passkeys),
});

describe('loadSignInSettings', () => {
  it('asks for everything at once, without waiting for any answer', () => {
    const never = () => new Promise<never>(() => {});
    const read = { features: vi.fn(never), accounts: vi.fn(never), passkeys: vi.fn(never) };

    void loadSignInSettings(read);

    expect(read.features).toHaveBeenCalled();
    expect(read.accounts).toHaveBeenCalled();
    expect(read.passkeys).toHaveBeenCalled();
  });

  it('returns what each one answered', async () => {
    await expect(loadSignInSettings(readers())).resolves.toEqual({ features, accounts, passkeys });
  });

  it.each(['features', 'accounts', 'passkeys'] as const)(
    'gives null for %s alone when it cannot be read',
    async (failing) => {
      const read = readers();
      read[failing].mockRejectedValue(new TypeError('fetch failed'));

      await expect(loadSignInSettings(read)).resolves.toEqual({ features, accounts, passkeys, [failing]: null });
    },
  );

  it('keeps an empty list apart from one that could not be read', async () => {
    const read = { ...readers(), accounts: async () => null, passkeys: async () => [] };

    await expect(loadSignInSettings(read)).resolves.toEqual({ features, accounts: null, passkeys: [] });
  });
});
