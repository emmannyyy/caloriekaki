/**
 * Keeps meal photos for good. Camera and picker files live in a cache iOS may
 * clear at any time, and the app's folder path changes on every update, so
 * photos are copied into Documents and their paths rebuilt when read. The copy is
 * a small JPEG: album photos can be huge, or in a format some screens can't show.
 */
import { shrinkPhoto } from '../ai/imagePrep';

const FOLDER = 'meal_photos/';

let documentDirectory: string | null = null;

async function loadFileSystem() {
  const fs = await import('expo-file-system/legacy');
  documentDirectory = fs.documentDirectory ?? null;
  return fs;
}

/** Call once before reading meals so stored paths can be rebuilt. */
export async function initMealPhotos(): Promise<void> {
  try {
    await loadFileSystem();
  } catch {
    documentDirectory = null;
  }
}

export async function keepMealPhoto(uri: string | undefined, name: string): Promise<string | undefined> {
  if (!uri || uri.includes(`/${FOLDER}`)) return uri;
  try {
    const fs = await loadFileSystem();
    if (!documentDirectory) return uri;
    const folder = documentDirectory + FOLDER;
    await fs.makeDirectoryAsync(folder, { intermediates: true });
    const target = `${folder}${name.replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
    const small = await shrinkPhoto(uri).catch(() => null);
    if (small) await fs.moveAsync({ from: small, to: target });
    else await fs.copyAsync({ from: uri, to: target });
    return target;
  } catch {
    return uri; // A meal is still worth logging without its photo.
  }
}

export function resolveMealPhoto(uri: string | undefined, root = documentDirectory): string | undefined {
  if (!uri || !root) return uri;
  const at = uri.lastIndexOf(`/${FOLDER}`);
  return at < 0 ? uri : root + FOLDER + uri.slice(at + FOLDER.length + 1);
}

export async function deleteAllMealPhotos(): Promise<void> {
  try {
    const fs = await loadFileSystem();
    if (documentDirectory) await fs.deleteAsync(documentDirectory + FOLDER, { idempotent: true });
  } catch {
    // Nothing to delete.
  }
}

/** Removes one kept photo. Files outside our folder are left alone. */
export async function deleteMealPhoto(uri: string): Promise<void> {
  if (!uri.includes(`/${FOLDER}`)) return;
  try {
    const fs = await loadFileSystem();
    await fs.deleteAsync(uri, { idempotent: true });
  } catch {
    // Already gone.
  }
}
