import { PixelRatio, Platform } from 'react-native';

/**
 * What to ask view-shot for to get exactly this many pixels: it counts in
 * points on iOS, but in real pixels on Android.
 */
export function pictureSize(width: number, height: number): { width: number; height: number } {
  if (Platform.OS === 'android') return { width, height };
  return { width: width / PixelRatio.get(), height: height / PixelRatio.get() };
}

/** Opens the phone's share sheet for a finished picture. Throws when it can't. */
export async function sharePicture(uri: string | undefined, fileName: string, dialogTitle: string): Promise<void> {
  const Sharing = await import('expo-sharing');
  if (!uri || !(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable');
  await Sharing.shareAsync(await named(uri, fileName), { mimeType: 'image/png', dialogTitle });
}

/** The share sheet shows the file's name, so give it one a person would. */
async function named(uri: string, fileName: string): Promise<string> {
  try {
    const fs = await import('expo-file-system/legacy');
    const to = `${fs.cacheDirectory}${fileName}`;
    await fs.deleteAsync(to, { idempotent: true });
    await fs.copyAsync({ from: uri.startsWith('file:') ? uri : `file://${uri}`, to });
    return to;
  } catch {
    return uri;
  }
}
