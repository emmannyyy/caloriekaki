/// <reference types="node" />
/** Makes attestations the way Apple does, under a root of our own. */
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';

const DAY = 86_400_000;
export const OUR_APP = 'VCHP3V7CQM.com.emmannyyy.caloriekaki';
const NONCE_OID = '1.2.840.113635.100.8.2';
export const sha256 = (...parts: Array<Buffer | string>): Buffer =>
  parts.reduce((hash, part) => hash.update(part), createHash('sha256')).digest();

/* ----------------------------------- DER ---------------------------------- */

const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const size = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const seq = (...parts: Buffer[]) => tlv(0x30, ...parts);
const oid = (dotted: string): Buffer => {
  const [first, second, ...rest] = dotted.split('.').map(Number);
  const bytes = [first * 40 + second];
  for (const part of rest) {
    const groups = [part & 127];
    for (let left = part >> 7; left > 0; left >>= 7) groups.unshift((left & 127) | 128);
    bytes.push(...groups);
  }
  return tlv(0x06, Buffer.from(bytes));
};
const name = (text: string) => seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(text)))));
const time = (ms: number) => tlv(0x18, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`));
const extension = (id: string, value: Buffer) => seq(oid(id), tlv(0x04, value));
/** How Apple wraps the nonce: a sequence holding one tagged octet string. */
const nonceExtension = (nonce: Buffer) => extension(NONCE_OID, seq(tlv(0xa1, tlv(0x04, nonce))));

type Keys = { publicKey: KeyObject; privateKey: KeyObject };
export const newKeys = (namedCurve = 'P-256'): Keys => generateKeyPairSync('ec', { namedCurve });

interface CertOptions {
  subject: string;
  issuer: string;
  publicKey: KeyObject;
  signedBy: KeyObject;
  from: number;
  to: number;
  ca?: boolean;
  extensions?: Buffer[];
}
let serial = 1;
export function makeCert(options: CertOptions): Buffer {
  const ecdsa = seq(oid('1.2.840.10045.4.3.2'));
  const basics = extension('2.5.29.19', options.ca ? seq(tlv(0x01, Buffer.from([255]))) : seq());
  const body = seq(
    tlv(0xa0, tlv(0x02, Buffer.from([2]))),
    tlv(0x02, Buffer.from([(serial += 1) & 127])),
    ecdsa,
    name(options.issuer),
    seq(time(options.from), time(options.to)),
    name(options.subject),
    options.publicKey.export({ type: 'spki', format: 'der' }),
    tlv(0xa3, seq(basics, ...(options.extensions ?? []))),
  );
  return seq(body, ecdsa, tlv(0x03, Buffer.from([0]), sign('sha256', body, options.signedBy)));
}
const pem = (der: Buffer) => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`;

/* ---------------------------------- CBOR ---------------------------------- */

const head = (major: number, size: number): Buffer =>
  Buffer.from(size < 24 ? [(major << 5) | size] : size < 256 ? [(major << 5) | 24, size] : [(major << 5) | 25, size >> 8, size & 255]);
export function cbor(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (typeof value === 'number') return value < 0 ? head(1, -1 - value) : head(0, value);
  if (Array.isArray(value)) return Buffer.concat([head(4, value.length), ...value.map(cbor)]);
  const entries = value instanceof Map ? [...value] : Object.entries(value as object);
  return Buffer.concat([head(5, entries.length), ...entries.flat().map(cbor)]);
}

/* -------------------------------- Attestation ------------------------------ */

export interface AttestOptions {
  /** What the app hashed: the challenge the server gave it. Or the hash itself. */
  challenge?: string;
  challengeHash?: Buffer;
  keys?: Keys;
  now?: number;
  appId?: string;
  counter?: number;
  aaguid?: string;
  credentialId?: Buffer;
  format?: string;
  /** Replaces the nonce Apple would sign. Null leaves it out. */
  nonce?: Buffer | null;
  /** 2 is TestFlight, 4 the App Store. Left out by older versions of iOS. */
  category?: number;
  leafFrom?: number;
  leafTo?: number;
  /** Signs the phone's certificate with a key the authority doesn't know. */
  wrongSigner?: boolean;
  chain?: (chain: Buffer[]) => Buffer[];
  receipt?: Buffer;
}

export class FakeApple {
  private rootKeys = newKeys('P-384');
  private middleKeys = newKeys('P-384');
  private middle: Buffer;
  readonly root: Buffer;

  constructor(now: number, { middleIsCa = true, middleTo = now + 1000 * DAY } = {}) {
    const from = now - 1000 * DAY;
    this.root = makeCert({ subject: 'Root', issuer: 'Root', publicKey: this.rootKeys.publicKey, signedBy: this.rootKeys.privateKey, from, to: now + 5000 * DAY, ca: true });
    this.middle = makeCert({ subject: 'CA 1', issuer: 'Root', publicKey: this.middleKeys.publicKey, signedBy: this.rootKeys.privateKey, from, to: middleTo, ca: middleIsCa });
  }
  get rootPem() {
    return pem(this.root);
  }

  attest(options: AttestOptions): { keyId: string; attestation: string } {
    const keys = options.keys ?? newKeys();
    const now = options.now ?? Date.now();
    const { x, y } = keys.publicKey.export({ format: 'jwk' });
    const point = [Buffer.from([4]), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')];
    const keyId = sha256(...point);
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(options.counter ?? 0);
    const credentialId = options.credentialId ?? keyId;
    const category = Buffer.alloc(4);
    category.writeUInt32LE(options.category ?? 0);
    const authData = Buffer.concat([
      sha256(options.appId ?? OUR_APP),
      Buffer.from([0x40]),
      counter,
      Buffer.from((options.aaguid ?? 'appattest').padEnd(16, '\0')),
      Buffer.from([credentialId.length >> 8, credentialId.length & 255]),
      credentialId,
      cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, point[1]], [-3, point[2]]])),
      ...(options.category === undefined ? [] : [cbor({ apple_bundle_version_01: '32', apple_validation_category_01: category })]),
    ]);
    const nonce = options.nonce === undefined ? sha256(authData, options.challengeHash ?? sha256(options.challenge ?? '')) : options.nonce;
    const leaf = makeCert({
      subject: 'phone',
      issuer: 'CA 1',
      publicKey: keys.publicKey,
      signedBy: options.wrongSigner ? newKeys('P-384').privateKey : this.middleKeys.privateKey,
      from: options.leafFrom ?? now - DAY,
      to: options.leafTo ?? now + 2 * DAY,
      extensions: nonce ? [nonceExtension(nonce)] : [],
    });
    const chain = [leaf, this.middle];
    const attestation = cbor({
      fmt: options.format ?? 'apple-appattest',
      attStmt: { x5c: options.chain ? options.chain(chain) : chain, receipt: options.receipt ?? Buffer.alloc(3900, 7) },
      authData,
    });
    return { keyId: keyId.toString('base64'), attestation: attestation.toString('base64') };
  }
}
