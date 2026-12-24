import { describe, expect, it, jest } from '@jest/globals';

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  getEnrolledLevelAsync: jest.fn(async () => 0),
  authenticateAsync: jest.fn(async () => ({ success: false, error: 'not_enrolled' })),
}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 2,
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo', () => ({
  requireOptionalNativeModule: jest.fn(() => null),
}));

import { buyPro, loadOffers, manageSubscription, syncPro } from '../src/services/purchases';
import { authenticateVault } from '../src/services/physiqueVault';
import { excludeFromBackup, protectVaultPath, setVaultPrivacyCover } from '../src/services/vaultProtection';

describe('Android platform guards', () => {
  it('guards all StoreKit purchase paths on Android', async () => {
    expect(await loadOffers()).toEqual([]);
    expect(await buyPro('caloriekaki.pro.monthly', 'tok')).toBe('failed');
    expect(await syncPro('tok', true)).toBeNull();
    await expect(manageSubscription()).resolves.toBeUndefined();
  });

  it('treats Android not_enrolled as NO_PASSCODE with Android wording', async () => {
    const res = await authenticateVault();
    expect(res.authenticated).toBe(false);
    expect(res.noPasscode).toBe(true);
    expect(res.method).toBe('unavailable');
    expect(res.error).toMatch(/screen lock/i);
    expect(res.error).not.toMatch(/iPhone|Face ID|Touch ID/i);
  });

  it('falls back safely when VaultGuard native module is absent', async () => {
    expect(await excludeFromBackup('/tmp/physique_vault')).toBe(false);
    expect(await protectVaultPath('/tmp/physique_vault')).toBe(false);
    await expect(setVaultPrivacyCover(true)).resolves.toBeUndefined();
  });
});
