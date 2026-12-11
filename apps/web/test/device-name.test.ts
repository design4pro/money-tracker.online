import { describe, expect, it } from 'vitest';
import { deviceName } from '~/lib/device-name';

const WEBKIT = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const MAC = 'Macintosh; Intel Mac OS X 10_15_7';
const IPHONE = 'iPhone; CPU iPhone OS 18_0 like Mac OS X';

describe('deviceName', () => {
  it.each([
    ['Chrome on Mac', `Mozilla/5.0 (${MAC}) ${WEBKIT} Chrome/140.0.0.0 Safari/537.36`],
    ['Safari on Mac', `Mozilla/5.0 (${MAC}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15`],
    ['Safari on iPhone', `Mozilla/5.0 (${IPHONE}) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1`],
    ['Chrome on iPhone', `Mozilla/5.0 (${IPHONE}) AppleWebKit/605.1.15 CriOS/140.0 Mobile/15E148 Safari/604.1`],
    ['Firefox on Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0'],
    ['Edge on Windows', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/140.0 Safari/537.36 Edg/140.0`],
    ['Chrome on Android', `Mozilla/5.0 (Linux; Android 10; K) ${WEBKIT} Chrome/140.0 Mobile Safari/537.36`],
    ['Linux', 'Mozilla/5.0 (X11; Linux x86_64) SomethingElse/1.0'],
    ['Passkey', 'curl/8.0'],
  ])('is "%s"', (name, userAgent) => {
    expect(deviceName(userAgent)).toBe(name);
  });

  it('answers with the given name for a browser it cannot tell', () => {
    expect(deviceName('curl/8.0', 'Unknown device')).toBe('Unknown device');
  });
});
