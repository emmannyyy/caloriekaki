/// <reference types="node" />
/**
 * Checks that an App Attest statement came from Apple, about a real iPhone
 * running our own app. Follows "Validating apps that connect to your server":
 * https://developer.apple.com/documentation/devicecheck/validating-apps-that-connect-to-your-server
 * Runs on the server only.
 */
import { createHash, X509Certificate } from 'node:crypto';

/** Apple App Attestation Root CA, from apple.com/certificateauthority/private. Phones don't send it, so it is kept whole. */
export const APPLE_ATTEST_ROOT = `-----BEGIN CERTIFICATE-----
MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYw
JAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwK
QXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNa
Fw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlv
biBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9y
bmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdh
NbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9au
Yen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/
MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn
53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijV
oyFraWVIyd/dganmrduC1bmTBGwD
-----END CERTIFICATE-----
`;

/** Team id and bundle id. */
export const ATTESTED_APP_ID = 'VCHP3V7CQM.com.emmannyyy.caloriekaki';
/** A real one is about 6 KB. */
export const MAX_ATTESTATION_BYTES = 16_384;

const PRODUCTION = Buffer.from('appattest'.padEnd(16, '\0'));
const DEVELOPMENT = Buffer.from('appattestdevelop');
/** How the app was installed, which newer versions of iOS say. */
const TESTFLIGHT = 2;
const DEVELOPMENT_SIGNED = 3;
const APP_STORE = 4;

const sha256 = (...parts: Array<Uint8Array | string>): Buffer =>
  parts.reduce((hash, part) => hash.update(part), createHash('sha256')).digest();

/* ---------------------------------- CBOR ---------------------------------- */

type Cbor = number | string | Buffer | Cbor[] | Map<number | string, Cbor>;

/** Reads whole numbers, bytes, text, lists and maps of a stated length, one after another. Throws on anything else. */
export function readCbor(data: Buffer): Cbor[] {
  let at = 0;
  const bad = () => new Error('bad cbor');
  const take = (size: number): Buffer => {
    if (size > data.length - at) throw bad();
    at += size;
    return data.subarray(at - size, at);
  };
  const readSize = (info: number): number => {
    if (info < 24) return info;
    if (info > 26) throw bad();
    const width = 1 << (info - 24);
    return take(width).readUIntBE(0, width);
  };
  const read = (depth: number): Cbor => {
    if (depth > 6) throw bad();
    const [first] = take(1);
    const size = readSize(first & 31);
    switch (first >> 5) {
      case 0:
        return size;
      case 1:
        return -1 - size;
      case 2:
        return take(size);
      case 3:
        try {
          return new TextDecoder('utf-8', { fatal: true }).decode(take(size));
        } catch {
          throw bad();
        }
      case 4: {
        // Every item takes at least a byte, so a made-up length stops here.
        if (size > data.length - at) throw bad();
        return Array.from({ length: size }, () => read(depth + 1));
      }
      case 5: {
        if (size * 2 > data.length - at) throw bad();
        const map = new Map<number | string, Cbor>();
        for (let i = 0; i < size; i += 1) {
          const key = read(depth + 1);
          if ((typeof key !== 'string' && typeof key !== 'number') || map.has(key)) throw bad();
          map.set(key, read(depth + 1));
        }
        return map;
      }
      default:
        throw bad();
    }
  };
  const items: Cbor[] = [];
  while (at < data.length) items.push(read(0));
  return items;
}

/* ------------------------------- Certificates ------------------------------ */

const EXTENSIONS = 0xa3;
const OCTETS = 0x04;
/** 1.2.840.113635.100.8.2, where Apple puts the nonce. */
const NONCE_OID = Buffer.from('2a864886f763640802', 'hex');

interface DerItem {
  tag: number;
  body: Buffer;
}

/** Splits DER into the items side by side in it. */
function derItems(data: Buffer): DerItem[] {
  const items: DerItem[] = [];
  for (let at = 0; at < data.length; ) {
    const tag = data[at];
    let size = data[at + 1];
    let start = at + 2;
    if (size > 0x82 || size === 0x80) throw new Error('bad certificate');
    if (size > 0x80) {
      const width = size & 0x7f;
      if (start + width > data.length) throw new Error('bad certificate');
      size = data.readUIntBE(start, width);
      start += width;
    }
    if (size === undefined || start + size > data.length) throw new Error('bad certificate');
    items.push({ tag, body: data.subarray(start, start + size) });
    at = start + size;
  }
  return items;
}

/** The nonce in the phone's certificate: a sequence holding one tagged octet string. */
function nonceIn(certificate: X509Certificate): Buffer {
  const [whole] = derItems(certificate.raw);
  const [contents] = derItems(whole.body);
  const wrapper = derItems(contents.body).find(({ tag }) => tag === EXTENSIONS);
  const extensions = wrapper ? derItems(derItems(wrapper.body)[0].body).map(({ body }) => derItems(body)) : [];
  const found = extensions.filter(([id]) => id?.body.equals(NONCE_OID));
  const value = found.length === 1 ? found[0].at(-1) : undefined;
  if (!value) throw new Error('no nonce');
  const [sequence] = derItems(value.body);
  const [tagged] = derItems(sequence.body);
  const [octets] = derItems(tagged.body);
  if (octets?.tag !== OCTETS) throw new Error('no nonce');
  return octets.body;
}

/** The phone's certificate, once both have been traced to the root. */
function trustedLeaf(x5c: Cbor | undefined, rootPem: string, now: Date): X509Certificate {
  if (!Array.isArray(x5c) || x5c.length !== 2 || !x5c.every(Buffer.isBuffer)) throw new Error('bad chain');
  const root = new X509Certificate(rootPem);
  const [leaf, authority] = x5c.map((der) => new X509Certificate(der as Buffer));
  const isSigned =
    authority.ca && authority.checkIssued(root) && authority.verify(root.publicKey) && !leaf.ca && leaf.checkIssued(authority) && leaf.verify(authority.publicKey);
  if (!isSigned) throw new Error('bad chain');
  for (const { validFrom, validTo } of [leaf, authority, root]) {
    if (now < new Date(validFrom) || now > new Date(validTo)) throw new Error('certificate not valid now');
  }
  return leaf;
}

/* -------------------------------- Attestation ------------------------------ */

export interface Attestation {
  attestation: Buffer;
  /** As the phone gave it, in base64. */
  keyId: string;
  /** The SHA-256 of our challenge, which the app passed to Apple. */
  clientDataHash: Buffer;
}

export interface AttestationOptions {
  /** Accepts builds run from Xcode too. For staging only. */
  allowDevelopment?: boolean;
  rootPem?: string;
  now?: Date;
  appId?: string;
  /** The ways of installing the app that count. */
  categories?: number[];
}

/** Returns a name for the phone's key, or throws with the check that failed. */
export function verifyAttestation({ attestation, keyId, clientDataHash }: Attestation, options: AttestationOptions = {}): { keyHash: string } {
  if (attestation.length > MAX_ATTESTATION_BYTES) throw new Error('too large');
  const [statement, ...extra] = readCbor(attestation);
  if (!(statement instanceof Map) || extra.length > 0 || statement.get('fmt') !== 'apple-appattest') throw new Error('wrong format');
  const [details, authData] = [statement.get('attStmt'), statement.get('authData')];
  if (!(details instanceof Map) || !Buffer.isBuffer(authData)) throw new Error('wrong format');

  const leaf = trustedLeaf(details.get('x5c'), options.rootPem ?? APPLE_ATTEST_ROOT, options.now ?? new Date());
  if (!nonceIn(leaf).equals(sha256(authData, clientDataHash))) throw new Error('wrong nonce');

  const { crv, x, y } = leaf.publicKey.export({ format: 'jwk' });
  const key = Buffer.from(keyId, 'base64');
  if (crv !== 'P-256' || !key.equals(sha256(Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')))) throw new Error('wrong key');

  // 32 bytes of app, 1 of flags, 4 of counter, 16 of environment, 2 of length, 32 of credential, then the key and any extras.
  if (authData.length < 87) throw new Error('wrong format');
  if (!authData.subarray(0, 32).equals(sha256(options.appId ?? ATTESTED_APP_ID))) throw new Error('wrong app');
  if (authData.readUInt32BE(33) !== 0) throw new Error('key used before');
  const environment = authData.subarray(37, 53);
  if (!environment.equals(PRODUCTION) && !(options.allowDevelopment && environment.equals(DEVELOPMENT))) throw new Error('wrong environment');
  if (authData.readUInt16BE(53) !== 32 || !authData.subarray(55, 87).equals(key)) throw new Error('wrong credential');

  // Only newer versions of iOS add these, and Apple doesn't set the flag that says so.
  const [, extensions] = readCbor(authData.subarray(87));
  const category = extensions instanceof Map ? extensions.get('apple_validation_category_01') : undefined;
  if (category !== undefined) {
    const allowed = options.categories ?? [TESTFLIGHT, APP_STORE, ...(options.allowDevelopment ? [DEVELOPMENT_SIGNED] : [])];
    const value = Buffer.isBuffer(category) && category.length === 4 ? category.readUInt32LE() : category;
    if (typeof value !== 'number' || !allowed.includes(value)) throw new Error('not from TestFlight or the App Store');
  }
  return { keyHash: sha256(key).toString('hex') };
}
