import { describe, expect, it } from 'vitest';

import { namesToIgnore } from '../src/lib/ignored-names';

describe('namesToIgnore', () => {
  it('is the name of the payee, then each alias', () => {
    expect(namesToIgnore({ name: 'Corner Shop', aliases: ['CORNER SHP', 'SHOP 123'] })).toEqual([
      'Corner Shop',
      'CORNER SHP',
      'SHOP 123',
    ]);
  });

  it('lists a spelling that differs only in case or surrounding spaces once', () => {
    expect(namesToIgnore({ name: 'Corner Shop', aliases: ['CORNER SHOP', ' corner shop ', 'SHOP 123'] })).toEqual([
      'Corner Shop',
      'SHOP 123',
    ]);
  });
});
