/**
 * Asks iOS to leave the physique vault out of backups and to keep it encrypted
 * while the phone is locked. The native half lives in `modules/vault-guard`.
 * Builds without it (Android, Expo Go, older builds) get `false`, and screens
 * must not promise the protection then.
 */
interface VaultGuardModule {
  excludeFromBackup: (path: string) => Promise<boolean>;
  setCompleteProtection: (path: string) => Promise<boolean>;
  setPrivacyCover: (on: boolean) => Promise<void>;
}

async function loadGuard(): Promise<VaultGuardModule | null> {
  try {
    const { requireOptionalNativeModule } = await import('expo');
    return requireOptionalNativeModule<VaultGuardModule>('VaultGuard');
  } catch {
    return null; // Not in a native app.
  }
}

/** Leaves a folder and everything in it out of backups. True only when iOS confirmed it. */
export async function excludeFromBackup(path: string): Promise<boolean> {
  try {
    return (await (await loadGuard())?.excludeFromBackup(path)) ?? false;
  } catch {
    return false;
  }
}

/** Protects a folder and everything in it. True only when iOS confirmed both parts. */
export async function protectVaultPath(path: string): Promise<boolean> {
  try {
    const guard = await loadGuard();
    if (!guard) return false;
    const excluded = await guard.excludeFromBackup(path);
    return (await guard.setCompleteProtection(path)) && excluded;
  } catch {
    return false;
  }
}

/** While on, iOS hides the app before it takes the app-switcher picture. */
export async function setVaultPrivacyCover(on: boolean): Promise<void> {
  try {
    await (await loadGuard())?.setPrivacyCover(on);
  } catch {
    // The screen's own cover still shows.
  }
}
