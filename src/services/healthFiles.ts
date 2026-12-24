/**
 * Files holding something read from Apple Health. They stay out of iCloud and
 * computer backups, as App Store rule 5.1.3 asks. A marked folder is used
 * rather than marked files, because saving a file again drops its mark.
 */
import { excludeFromBackup } from './vaultProtection';

export interface HealthFileSystem {
  documentDirectory: string | null;
  cacheDirectory?: string | null;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean }>;
  makeDirectoryAsync?: (uri: string, options?: { intermediates?: boolean }) => Promise<void>;
}

const FOLDER = 'health-private/';

/** Null when there's nowhere safe, and then it's kept in memory only. */
export async function healthFolder(fs: HealthFileSystem): Promise<string | null> {
  // The cache is never backed up, but iOS may empty it. Health can be read again then.
  const cache = fs.cacheDirectory ?? null;
  if (!fs.documentDirectory || !fs.makeDirectoryAsync) return cache;
  const folder = `${fs.documentDirectory}${FOLDER}`;
  try {
    if (!(await fs.getInfoAsync(folder)).exists) await fs.makeDirectoryAsync(folder, { intermediates: true });
    return (await excludeFromBackup(folder)) ? folder : cache;
  } catch {
    return cache;
  }
}
