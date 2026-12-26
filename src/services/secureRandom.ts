/**
 * Cryptographically strong random identifiers without adding a native dependency.
 *
 * On iOS and Android, `expo-modules-core` exposes native `globalThis.expo.uuidv4`
 * (backed by `NSUUID` / `java.util.UUID.randomUUID()`). On web and in Node tests,
 * falls back to Web Crypto (`crypto.randomUUID` / `crypto.getRandomValues`).
 * Never falls back to `Math.random()`.
 */

type GlobalWithRandom = {
  expo?: { uuidv4?: () => string };
  crypto?: {
    randomUUID?: () => string;
    getRandomValues?: (array: Uint8Array) => Uint8Array;
  };
};

/** Returns one RFC-4122 v4 UUID from a secure source, or throws if none exists. */
export function secureUuid(): string {
  const g = globalThis as unknown as GlobalWithRandom;
  const nativeUuid = g.expo?.uuidv4;
  if (typeof nativeUuid === 'function') {
    const value = nativeUuid();
    if (typeof value === 'string' && value.length > 0) return value;
  }

  const cryptoObj = g.crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    const value = cryptoObj.randomUUID();
    if (typeof value === 'string' && value.length > 0) return value;
  }

  if (typeof cryptoObj?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  throw new Error('No secure random source is available.');
}

/** Two v4 UUIDs joined (~244 bits of entropy) for new device identifiers. */
export function secureDeviceId(): string {
  return `ck_device_${secureUuid()}_${secureUuid()}`;
}
