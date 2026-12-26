/**
 * Shows our server that this is a real iPhone running our app, using Apple's App
 * Attest. The native half lives in `modules/app-attest`. Phones that can't do it
 * (Android, simulators, older builds) keep working: their free AI comes out of a
 * smaller shared total. So this runs quietly, and never gets in anyone's way.
 */
import { authedRequest, type CloudRequestOptions, type CloudUsage } from './cloudSession';
import { getSecureItemOrThrow, removeSecureItem, setSecureItem } from './secureKeys';
import { sha256Base64 } from './sha256';

interface AppAttestModule {
  isSupported: () => boolean;
  generateKey: () => Promise<string>;
  attestKey: (keyId: string, challengeHashBase64: string) => Promise<string>;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
export const MAX_TRIES_A_DAY = 3;

interface Tries {
  /** When each try in the last day began. */
  at: number[];
  /** Failures in a row. Each doubles the wait. */
  failures: number;
  /** Not before this. */
  retryAt: number;
}

let hasTried = false;

async function loadModule(): Promise<AppAttestModule | null> {
  try {
    const { requireOptionalNativeModule } = await import('expo');
    return requireOptionalNativeModule<AppAttestModule>('AppAttest');
  } catch {
    return null; // Not in a native app.
  }
}

function readTries(stored: string | null, now: number): Tries {
  try {
    const { at, failures, retryAt } = JSON.parse(stored ?? '') as Tries;
    // Times ahead of now are from before the clock was changed.
    return {
      at: at.filter((time) => time <= now && now - time < DAY_MS),
      failures: Number(failures) || 0,
      retryAt: retryAt - now <= DAY_MS ? retryAt : 0,
    };
  } catch {
    return { at: [], failures: 0, retryAt: 0 };
  }
}

const saveTries = (tries: Tries) => setSecureItem('app_attest_tries', JSON.stringify(tries));

/**
 * Call with what the server just said about this account. Does nothing unless
 * there is an account and it isn't proven, and at most once each time the app opens.
 */
export async function proveThisPhone(usage: Pick<CloudUsage, 'proven'>, options?: CloudRequestOptions): Promise<void> {
  if (usage.proven !== false || hasTried) return;
  hasTried = true;
  try {
    await prove(options);
  } catch {
    // Another launch will try again.
  }
}

async function prove(options?: CloudRequestOptions): Promise<void> {
  const appAttest = await loadModule();
  if (!appAttest?.isSupported()) return;

  const now = Date.now();
  const tries = readTries(await getSecureItemOrThrow('app_attest_tries'), now);
  if (tries.at.length >= MAX_TRIES_A_DAY || now < tries.retryAt) return;
  const failures = tries.failures + 1;
  const started: Tries = { at: [...tries.at, now], failures, retryAt: now + Math.min(DAY_MS, HOUR_MS * 2 ** (failures - 1)) };
  // Counted before starting, so being closed halfway counts too.
  await saveTries(started);

  // Never renews the session: if it has just been deleted, this must not make another.
  const post = (path: string, body: object) => authedRequest(path, { method: 'POST', body, renew: false }, options);
  const asked = await post('/auth/attest/challenge', {});
  if (!asked?.ok) return;
  const { challenge } = (await asked.json()) as { challenge?: unknown };
  if (typeof challenge !== 'string' || !challenge) return;

  let keyId = await getSecureItemOrThrow('app_attest_key_id');
  if (!keyId) {
    keyId = await appAttest.generateKey();
    await setSecureItem('app_attest_key_id', keyId);
  }
  let attestation: string;
  try {
    attestation = await appAttest.attestKey(keyId, sha256Base64(challenge));
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    // Apple asks for the same key again later when its servers can't be reached, and a new one after anything else.
    if (code === 'ERR_APP_ATTEST_SERVER_UNAVAILABLE') return;
    await removeSecureItem('app_attest_key_id');
    // Nothing to wait for: this key was from before a restore or a reinstall.
    if (code === 'ERR_APP_ATTEST_INVALID_KEY') await saveTries({ ...started, failures: tries.failures, retryAt: 0 });
    return;
  }

  // Apple vouches for a key once, so whatever our server says, this one has no more use.
  await removeSecureItem('app_attest_key_id');
  const answer = await post('/auth/attest', { keyId, attestation, challenge });
  if (answer?.ok) await removeSecureItem('app_attest_tries');
}
