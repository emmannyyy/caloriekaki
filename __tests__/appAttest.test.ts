/// <reference types="node" />
import { X509Certificate } from 'node:crypto';
import { APPLE_ATTEST_ROOT, MAX_ATTESTATION_BYTES, readCbor, verifyAttestation } from '../src/server/appAttest';
import { APPLE_SAMPLE } from './support/appleAttestationSample';
import { type AttestOptions, cbor, FakeApple, newKeys, sha256 } from './support/fakeAppAttest';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-26T04:00:00Z');
const apple = new FakeApple(NOW);
const check = (options: Partial<AttestOptions> = {}, extra: { keyId?: string; challenge?: string; allowDevelopment?: boolean; from?: FakeApple; now?: number } = {}) => {
  const made = (extra.from ?? apple).attest({ challenge: 'c1', now: NOW, ...options });
  return verifyAttestation(
    { attestation: Buffer.from(made.attestation, 'base64'), keyId: extra.keyId ?? made.keyId, clientDataHash: sha256(extra.challenge ?? 'c1') },
    { rootPem: apple.rootPem, now: new Date(extra.now ?? NOW), allowDevelopment: extra.allowDevelopment },
  );
};

describe('a real phone', () => {
  it('is accepted, and its key is named the same way every time', () => {
    const keys = newKeys();
    const first = check({ keys });
    expect(first.keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(check({ keys })).toEqual(first);
    expect(check()).not.toEqual(first);
  });

  it('is accepted from TestFlight and the App Store on newer iOS, which says which', () => {
    expect(() => check({ category: 2 })).not.toThrow();
    expect(() => check({ category: 4 })).not.toThrow();
  });
});

describe('Apple’s root', () => {
  it('is the one on apple.com/certificateauthority', () => {
    const root = new X509Certificate(APPLE_ATTEST_ROOT);
    expect(root.fingerprint256.replace(/:/g, '')).toBe('1CB9823BA28BA6AD2D33A006941DE2AE4F513EF1D4E831B9F7E0FA7B6242C932');
    expect(root.subject).toContain('CN=Apple App Attestation Root CA');
    expect(root.verify(root.publicKey)).toBe(true);
  });

  it('is used unless a test says otherwise', () => {
    const made = apple.attest({ challenge: 'c1', now: NOW });
    expect(() => verifyAttestation({ attestation: Buffer.from(made.attestation, 'base64'), keyId: made.keyId, clientDataHash: sha256('c1') }, { now: new Date(NOW) })).toThrow('bad chain');
  });

  it('passes every check on Apple’s own example but the last: that one came with iOS, not from a store', () => {
    const sample = { attestation: Buffer.from(APPLE_SAMPLE.attestation, 'base64'), keyId: APPLE_SAMPLE.keyId, clientDataHash: Buffer.from(APPLE_SAMPLE.clientData) };
    const options = { appId: APPLE_SAMPLE.appId, now: APPLE_SAMPLE.madeAt };
    expect(() => verifyAttestation(sample, options)).toThrow('not from TestFlight or the App Store');
    expect(() => verifyAttestation(sample, { ...options, categories: [1] })).not.toThrow();
    expect(() => verifyAttestation(sample, { ...options, categories: [1], now: new Date(NOW) })).toThrow('certificate not valid now');
    expect(() => verifyAttestation({ ...sample, clientDataHash: Buffer.from('another') }, options)).toThrow('wrong nonce');
    expect(() => verifyAttestation(sample, { now: APPLE_SAMPLE.madeAt })).toThrow('wrong app');
    expect(sample.attestation.length * 2).toBeLessThan(MAX_ATTESTATION_BYTES);
  });
});

describe('each check', () => {
  const other = new FakeApple(NOW);
  const cases: Array<[string, string, () => unknown]> = [
    ['another format', 'wrong format', () => check({ format: 'packed' })],
    ['a chain under another root', 'bad chain', () => check({}, { from: other })],
    ['a certificate the authority didn’t sign', 'bad chain', () => check({ wrongSigner: true })],
    ['an authority that isn’t one', 'bad chain', () => {
      const weak = new FakeApple(NOW, { middleIsCa: false });
      const made = weak.attest({ challenge: 'c1', now: NOW });
      return verifyAttestation({ attestation: Buffer.from(made.attestation, 'base64'), keyId: made.keyId, clientDataHash: sha256('c1') }, { rootPem: weak.rootPem, now: new Date(NOW) });
    }],
    ['one certificate', 'bad chain', () => check({ chain: ([leaf]) => [leaf] })],
    ['three certificates', 'bad chain', () => check({ chain: (chain) => [...chain, apple.root] })],
    ['certificates the wrong way round', 'bad chain', () => check({ chain: ([leaf, middle]) => [middle, leaf] })],
    ['a certificate that has ended', 'certificate not valid now', () => check({ leafTo: NOW - 1000 })],
    ['a certificate that hasn’t started', 'certificate not valid now', () => check({ leafFrom: NOW + 60_000 })],
    ['another challenge', 'wrong nonce', () => check({}, { challenge: 'c2' })],
    ['a nonce that doesn’t match', 'wrong nonce', () => check({ nonce: sha256('x') })],
    ['no nonce', 'no nonce', () => check({ nonce: null })],
    ['another key id', 'wrong key', () => check({}, { keyId: sha256('x').toString('base64') })],
    ['a key id that isn’t one', 'wrong key', () => check({}, { keyId: 'abc' })],
    ['another app', 'wrong app', () => check({ appId: 'VCHP3V7CQM.com.other' })],
    ['another team', 'wrong app', () => check({ appId: 'AAAAAAAAAA.com.emmannyyy.caloriekaki' })],
    ['a key used before', 'key used before', () => check({ counter: 1 })],
    ['a development build', 'wrong environment', () => check({ aaguid: 'appattestdevelop' })],
    ['an unknown environment', 'wrong environment', () => check({ aaguid: 'appattestX' }, { allowDevelopment: true })],
    ['another credential', 'wrong credential', () => check({ credentialId: sha256('x') })],
    ['a short credential', 'wrong credential', () => check({ credentialId: Buffer.alloc(4) })],
    ['an ad hoc build', 'not from TestFlight or the App Store', () => check({ category: 5 })],
    ['a build run from Xcode', 'not from TestFlight or the App Store', () => check({ category: 3 })],
  ];
  it.each(cases)('refuses %s', (_, reason, run) => expect(run).toThrow(reason));

  it('allows development builds only where that is switched on', () => {
    expect(() => check({ aaguid: 'appattestdevelop', category: 3 }, { allowDevelopment: true })).not.toThrow();
    expect(() => check({}, { allowDevelopment: true })).not.toThrow();
  });

  it('counts the authority’s own dates too', () => {
    const old = new FakeApple(NOW, { middleTo: NOW + DAY });
    const made = old.attest({ challenge: 'c1', now: NOW, leafTo: NOW + 5 * DAY });
    const run = (now: number) =>
      verifyAttestation({ attestation: Buffer.from(made.attestation, 'base64'), keyId: made.keyId, clientDataHash: sha256('c1') }, { rootPem: old.rootPem, now: new Date(now) });
    expect(() => run(NOW)).not.toThrow();
    expect(() => run(NOW + 2 * DAY)).toThrow('certificate not valid now');
  });
});

describe('reading CBOR', () => {
  const good = Buffer.from(apple.attest({ challenge: 'c1', now: NOW }).attestation, 'base64');
  const verify = (attestation: Buffer) =>
    verifyAttestation({ attestation, keyId: sha256('x').toString('base64'), clientDataHash: sha256('c1') }, { rootPem: apple.rootPem, now: new Date(NOW) });

  it('reads what it is given', () => {
    const value = new Map<unknown, unknown>([['a', [1, 300, -7]], [3, Buffer.from('hi')], ['b', new Map([[-1, '饭']])]]);
    expect(readCbor(cbor(value))).toEqual([value]);
    expect(readCbor(Buffer.concat([cbor(1), cbor('two')]))).toEqual([1, 'two']);
  });

  it('refuses it cut short, anywhere', () => {
    for (let size = 0; size < good.length; size += size < 80 ? 1 : 97) expect(() => verify(good.subarray(0, size))).toThrow(/cbor|format/);
    expect(() => verify(good.subarray(0, good.length - 1))).toThrow('cbor');
  });

  it('refuses anything after it', () => expect(() => verify(Buffer.concat([good, Buffer.from([0])]))).toThrow('format'));

  it('refuses too much of it, before reading any', () => {
    const large = Buffer.from(apple.attest({ challenge: 'c1', now: NOW, receipt: Buffer.alloc(MAX_ATTESTATION_BYTES) }).attestation, 'base64');
    expect(() => verify(large)).toThrow('too large');
  });

  it.each([
    ['a length past the end', '5affffffff00'],
    ['a list longer than what is left', '9affffffff01'],
    ['a map longer than what is left', 'baffffffff0101'],
    ['a 64-bit length', '5b000000000000000100'],
    ['no fixed length', '5f4100ff'],
    ['a float', 'fb3ff0000000000000'],
    ['a tag', 'c000'],
    ['the same key twice', 'a2616101616102'],
    ['text that isn’t UTF-8', '61ff'],
    ['a list used as a key', 'a18001'],
    ['very deep nesting', `${'81'.repeat(5000)}00`],
  ])('refuses %s', (_, hex) => expect(() => readCbor(Buffer.from(hex, 'hex'))).toThrow('cbor'));

  it('refuses damaged input, wherever the damage is', () => {
    for (let i = 0; i < 400; i += 1) {
      const damaged = Buffer.from(good);
      damaged[(i * 37) % damaged.length] ^= 1 << (i % 8);
      expect(() => verify(damaged)).toThrow();
    }
  });
});
