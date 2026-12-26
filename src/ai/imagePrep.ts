/**
 * Meal image preparation.
 *
 * On iOS/Android/web (Expo) we downscale to at most 896 px wide and re-encode
 * as JPEG at quality 0.72 with expo-image-manipulator, keeping Gemini image
 * token usage around/below ~1,000 tokens per scan while remaining plenty sharp
 * for food recognition.
 *
 * The module is safe to import in Node/Jest (where expo-image-manipulator is
 * unavailable): it lazy-loads the native module inside a try/catch and falls
 * back to a pure-TS passthrough that still produces a usable base64 data URL.
 */

import { oneAtATime } from '../services/oneAtATime';

export const MAX_IMAGE_WIDTH = 896;
export const JPEG_COMPRESSION_QUALITY = 0.72;
/** Alias kept for callers/tests that use the shorter name. */
export const JPEG_QUALITY = JPEG_COMPRESSION_QUALITY;

export interface MealImageInput {
  uri?: string;
  base64?: string;
  mimeType?: string;
  width?: number;
  height?: number;
}

export type MealImageSource = string | MealImageInput;

export type ImagePrepMethod = 'expo-image-manipulator' | 'passthrough';

export interface PreparedImage {
  /** Local file URI (native) or original/data URI (fallback). */
  uri: string;
  /** Raw base64 without the `data:` prefix (empty if only a URI was given offline). */
  base64: string;
  mimeType: string;
  /** `data:<mime>;base64,<base64>` (empty if no base64 is available). */
  dataUrl: string;
  width: number;
  height: number;
  /** Approximate decoded byte size. */
  byteLength: number;
  compressed: boolean;
  method: ImagePrepMethod;
}

export interface PrepareImageOptions {
  maxWidth?: number;
  quality?: number;
  /** Set false to skip expo-image-manipulator (useful in tests/evals). */
  allowNative?: boolean;
}

interface ResolvedImageInput {
  uri?: string;
  base64?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  nativeSource?: string;
}

function stripWhitespace(value: string): string {
  return value.replace(/\s+/g, '');
}

function parseDataUrl(value: string): { mimeType: string; base64: string } | null {
  const match = /^data:([^,]*?),(.*)$/s.exec(value);
  if (!match) return null;
  const metadata = match[1] ?? '';
  const payload = match[2] ?? '';
  const mimeMatch = /^([^;]+)/.exec(metadata);
  const mimeType = mimeMatch && mimeMatch[1] ? mimeMatch[1].trim() : 'image/jpeg';
  const isBase64 = /;base64(?:;|$)/i.test(metadata);
  if (isBase64) {
    return { mimeType, base64: stripWhitespace(payload) };
  }
  // Percent-encoded data URLs are uncommon for photos; keep bytes usable.
  try {
    const decoded = decodeURIComponent(payload);
    if (typeof btoa === 'function') {
      return { mimeType, base64: btoa(decoded) };
    }
  } catch {
    // Fall through to raw payload.
  }
  return { mimeType, base64: stripWhitespace(payload) };
}

function looksLikeBase64(value: string): boolean {
  const compact = stripWhitespace(value);
  return compact.length >= 16 && /^[A-Za-z0-9+/]+={0,2}$/.test(compact) && compact.length % 4 === 0;
}

function guessMimeTypeFromUri(uri: string): string {
  const lower = uri.split('?')[0].toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function resolveImageInput(input: MealImageSource): ResolvedImageInput {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) throw new Error('No image source provided.');
    if (trimmed.startsWith('data:')) {
      const parsed = parseDataUrl(trimmed);
      if (!parsed) throw new Error('Invalid image data URL.');
      return {
        uri: trimmed,
        base64: parsed.base64,
        mimeType: parsed.mimeType,
        nativeSource: trimmed,
      };
    }
    if (looksLikeBase64(trimmed)) {
      const base64 = stripWhitespace(trimmed);
      return {
        base64,
        mimeType: 'image/jpeg',
        nativeSource: `data:image/jpeg;base64,${base64}`,
      };
    }
    return { uri: trimmed, mimeType: guessMimeTypeFromUri(trimmed), nativeSource: trimmed };
  }

  if (!input || typeof input !== 'object') {
    throw new Error('No image source provided.');
  }

  let uri = input.uri?.trim() || undefined;
  let base64: string | undefined;
  let mimeType = input.mimeType?.trim() || undefined;

  if (input.base64 && input.base64.trim()) {
    const raw = input.base64.trim();
    if (raw.startsWith('data:')) {
      const parsed = parseDataUrl(raw);
      if (!parsed) throw new Error('Invalid image data URL.');
      base64 = parsed.base64;
      mimeType = mimeType ?? parsed.mimeType;
    } else {
      base64 = stripWhitespace(raw);
    }
  }

  if (uri && uri.startsWith('data:')) {
    const parsed = parseDataUrl(uri);
    if (!parsed) throw new Error('Invalid image data URL.');
    if (!base64) base64 = parsed.base64;
    mimeType = mimeType ?? parsed.mimeType;
  }

  if (!uri && !base64) {
    throw new Error('No image source provided.');
  }

  mimeType = mimeType ?? (uri ? guessMimeTypeFromUri(uri) : 'image/jpeg');
  const dataUrl = base64 ? `data:${mimeType};base64,${base64}` : undefined;

  return {
    uri,
    base64,
    mimeType,
    width: input.width,
    height: input.height,
    nativeSource: uri && !uri.startsWith('data:') ? uri : dataUrl ?? uri,
  };
}

function estimateBase64ByteLength(base64: string): number {
  if (!base64) return 0;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function buildPassthroughPreparedImage(resolved: ResolvedImageInput): PreparedImage {
  const mimeType = resolved.mimeType ?? 'image/jpeg';
  const base64 = resolved.base64 ?? '';
  const dataUrl = base64 ? `data:${mimeType};base64,${base64}` : '';
  return {
    uri: resolved.uri ?? dataUrl,
    base64,
    mimeType,
    dataUrl,
    width: resolved.width ?? 0,
    height: resolved.height ?? 0,
    byteLength: estimateBase64ByteLength(base64),
    compressed: false,
    method: 'passthrough',
  };
}

interface SavedJpeg {
  uri: string;
  width: number;
  height: number;
  base64?: string;
}

async function resizeToJpeg(
  source: string,
  { maxWidth, maxHeight, quality, base64 }: { maxWidth: number; maxHeight?: number; quality: number; base64: boolean },
): Promise<SavedJpeg> {
  const mod = await import('expo-image-manipulator');

  if (mod.ImageManipulator && typeof mod.ImageManipulator.manipulate === 'function') {
    // Downsample while decoding so full-resolution camera photos never blow up memory.
    const context = mod.ImageManipulator.manipulate(source, maxHeight ? { maxWidth, maxHeight } : { maxWidth });
    try {
      const image = await context.renderAsync();
      try {
        return await image.saveAsync({
          compress: quality,
          format: mod.SaveFormat.JPEG,
          base64,
        });
      } finally {
        try {
          image.release();
        } catch {
          // Ignore double-release / unsupported release.
        }
      }
    } finally {
      try {
        context.release();
      } catch {
        // Ignore.
      }
    }
  }
  if (typeof mod.manipulateAsync === 'function') {
    // Older SDK compatibility path.
    return mod.manipulateAsync(
      source,
      [{ resize: { width: maxWidth } }],
      { compress: quality, format: mod.SaveFormat.JPEG, base64 },
    );
  }
  throw new Error('expo-image-manipulator API unavailable.');
}

/** The longest side of a photo kept with a meal: sharp full screen, a few hundred KB. */
export const KEPT_PHOTO_SIDE = 1600;

/** Makes a small JPEG of a photo and says where it is. */
export async function shrinkPhoto(uri: string, side = KEPT_PHOTO_SIDE): Promise<string> {
  const saved = await oneAtATime(() =>
    resizeToJpeg(uri, { maxWidth: side, maxHeight: side, quality: 0.85, base64: false }),
  );
  return saved.uri;
}

async function compressWithExpoImageManipulator(
  source: string,
  maxWidth: number,
  quality: number,
): Promise<PreparedImage> {
  const saved = await oneAtATime(() => resizeToJpeg(source, { maxWidth, quality, base64: true }));

  if (!saved || !saved.base64) {
    throw new Error('expo-image-manipulator did not return base64 data.');
  }

  const base64 = stripWhitespace(saved.base64);
  return {
    uri: saved.uri,
    base64,
    mimeType: 'image/jpeg',
    dataUrl: `data:image/jpeg;base64,${base64}`,
    width: saved.width,
    height: saved.height,
    byteLength: estimateBase64ByteLength(base64),
    compressed: true,
    method: 'expo-image-manipulator',
  };
}

/**
 * Compresses/downscales a meal photo for multimodal analysis.
 * Accepts a local URI, an http(s) URI, a `data:image/...;base64,...` URL, raw
 * base64, or an object containing any of `uri`/`base64`/`mimeType`.
 */
export async function prepareMealImage(
  input: MealImageSource,
  options: PrepareImageOptions = {},
): Promise<PreparedImage> {
  const resolved = resolveImageInput(input);
  const maxWidth = options.maxWidth ?? MAX_IMAGE_WIDTH;
  const quality = options.quality ?? JPEG_COMPRESSION_QUALITY;
  const allowNative = options.allowNative !== false;

  if (allowNative && resolved.nativeSource) {
    try {
      return await compressWithExpoImageManipulator(resolved.nativeSource, maxWidth, quality);
    } catch {
      // Native module missing (Node/Jest) or source unreadable: use pure-TS fallback.
    }
  }

  return buildPassthroughPreparedImage(resolved);
}

/** Alias for callers that prefer the shorter name. */
export const prepareImage = prepareMealImage;

/**
 * Rough Gemini image-token estimate: 258 tokens per 768x768 tile. Useful for
 * assertions/telemetry; returns null when dimensions are unknown (fallback path).
 */
export function estimateGeminiImageTokens(
  width: number,
  height: number,
): number | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  const tilesX = Math.max(1, Math.ceil(width / 768));
  const tilesY = Math.max(1, Math.ceil(height / 768));
  return tilesX * tilesY * 258;
}
