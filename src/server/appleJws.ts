/// <reference types="node" />
/**
 * Checks that a purchase really came from Apple: the certificate chain must end
 * at Apple's root, carry Apple's App Store markers, and have signed the data.
 * Runs on the server only.
 */
import { createHash, verify, X509Certificate } from 'node:crypto';

/** SHA-256 of Apple Root CA - G3, from apple.com/certificateauthority. */
export const APPLE_ROOT_SHA256 = '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179';
/** 1.2.840.113635.100.6.11.1 and 1.2.840.113635.100.6.2.1, as they appear in a certificate. */
const LEAF_MARKER = Buffer.from('060a2a864886f76364060b01', 'hex');
const INTERMEDIATE_MARKER = Buffer.from('060a2a864886f76364060201', 'hex');

export const APP_BUNDLE_ID = 'com.emmannyyy.caloriekaki';
export const PRO_PRODUCT_IDS: readonly string[] = ['caloriekaki.pro.monthly', 'caloriekaki.pro.annual'];

const decode = (part: string): Record<string, unknown> => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/** Returns what Apple signed, or throws. */
export function verifyAppleJws(
  jws: string,
  options: { rootSha256?: string; now?: Date } = {},
): Record<string, unknown> {
  const parts = jws.split('.');
  if (parts.length !== 3) throw new Error('malformed');
  const { alg, x5c } = decode(parts[0]);
  if (alg !== 'ES256') throw new Error('wrong algorithm');
  if (!Array.isArray(x5c) || x5c.length !== 3) throw new Error('bad chain');

  const [leaf, intermediate, root] = x5c.map((der) => new X509Certificate(Buffer.from(String(der), 'base64')));
  if (createHash('sha256').update(root.raw).digest('hex') !== (options.rootSha256 ?? APPLE_ROOT_SHA256)) {
    throw new Error('untrusted root');
  }
  const now = options.now ?? new Date();
  for (const cert of [leaf, intermediate, root]) {
    if (now < new Date(cert.validFrom) || now > new Date(cert.validTo)) throw new Error('certificate not valid now');
  }
  if (!leaf.raw.includes(LEAF_MARKER) || !intermediate.raw.includes(INTERMEDIATE_MARKER)) throw new Error('not an App Store certificate');
  if (!intermediate.ca || !intermediate.verify(root.publicKey) || !leaf.verify(intermediate.publicKey)) throw new Error('bad chain');

  const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
  if (!verify('sha256', signed, { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(parts[2], 'base64url'))) {
    throw new Error('bad signature');
  }
  return decode(parts[1]);
}

export interface ProPurchase {
  originalTransactionId: string;
  productId: string;
  expiresAt: number;
  revoked: boolean;
  sandbox: boolean;
  signedAt: number;
}

/** Reads a verified transaction, or null when it isn't an Otterly Fit subscription. */
export function readProPurchase(tx: Record<string, unknown>): ProPurchase | null {
  if (tx.bundleId !== APP_BUNDLE_ID || typeof tx.productId !== 'string' || !PRO_PRODUCT_IDS.includes(tx.productId)) return null;
  if (tx.environment !== 'Production' && tx.environment !== 'Sandbox') return null;
  if (!tx.originalTransactionId || typeof tx.expiresDate !== 'number') return null;
  return {
    originalTransactionId: String(tx.originalTransactionId),
    productId: tx.productId,
    expiresAt: tx.expiresDate,
    revoked: typeof tx.revocationDate === 'number',
    sandbox: tx.environment === 'Sandbox',
    signedAt: typeof tx.signedDate === 'number' ? tx.signedDate : 0,
  };
}
