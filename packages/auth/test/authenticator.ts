import { isoBase64URL, isoCBOR } from '@simplewebauthn/server/helpers';

/** The user-present, user-verified and attested-credential-data bits of the authenticator data flags. */
const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const ATTESTED_DATA = 0x40;

const utf8 = (value: string) => new TextEncoder().encode(value);

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * A software authenticator's answer to a registration challenge: an ES256 key with `none` attestation, as the browser
 * would send it from a page at `origin`.
 */
export async function attest({
  challenge,
  origin,
  rpId,
  userVerified = true,
}: {
  challenge: string;
  origin: string;
  rpId: string;
  userVerified?: boolean;
}) {
  const keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey('jwk', keys.publicKey)) as JsonWebKey;
  const credentialId = crypto.getRandomValues(new Uint8Array(32));
  const publicKey = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, isoBase64URL.toBuffer(jwk.x!)],
      [-3, isoBase64URL.toBuffer(jwk.y!)],
    ]),
  );
  const flags = USER_PRESENT | ATTESTED_DATA | (userVerified ? USER_VERIFIED : 0);
  const authData = concat(
    new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(rpId))),
    new Uint8Array([flags, 0, 0, 0, 0]),
    new Uint8Array(16),
    new Uint8Array([0, credentialId.length]),
    credentialId,
    publicKey,
  );
  const attestationObject = isoCBOR.encode(
    new Map<string, unknown>([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', authData],
    ]) as never,
  );
  const id = isoBase64URL.fromBuffer(credentialId);
  return {
    id,
    rawId: id,
    type: 'public-key',
    clientExtensionResults: {},
    response: {
      clientDataJSON: isoBase64URL.fromUTF8String(
        JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
      ),
      attestationObject: isoBase64URL.fromBuffer(attestationObject),
      transports: ['internal'],
    },
  };
}
