import { PixelRatio, Platform, Share } from 'react-native';

/**
 * What to ask view-shot for to get exactly this many pixels: it counts in
 * points on iOS, but in real pixels on Android.
 */
export function pictureSize(width: number, height: number): { width: number; height: number } {
  if (Platform.OS === 'android') return { width, height };
  return { width: width / PixelRatio.get(), height: height / PixelRatio.get() };
}

/** Android never says whether something was shared, only that the sheet closed. */
export const reportsShares = (): boolean => Platform.OS === 'ios';

/** How long a button stays busy once the iPhone's share sheet is opening. */
const SHEET_MS = 1500;

/**
 * Opens the phone's share sheet for a finished picture. Throws when it can't.
 * `onShared` runs only when the phone says the picture was really shared.
 */
export async function sharePicture(uri: string | undefined, fileName: string, dialogTitle: string, onShared?: () => void): Promise<void> {
  if (uri && Platform.OS === 'ios') {
    const sheet = Share.share({ url: await named(uri, fileName) }).then(({ action }) => {
      if (action === Share.sharedAction) onShared?.();
    });
    sheet.catch(() => undefined);
    // iOS says nothing when someone picks an app and then backs out of it, so this can't wait for the answer.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const opened = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, SHEET_MS);
    });
    await Promise.race([sheet, opened]).finally(() => clearTimeout(timer));
    return;
  }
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
