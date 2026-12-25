/**
 * Duolingo-style haptics & sound effects engine for Otterly Fit.
 *
 * Lazily loads `expo-audio` (`createAudioPlayer`) and `expo-haptics` so this
 * module is completely safe to import and call in Jest/Node/Web environments
 * without native audio modules.
 */

import { getSoundEffectsEnabled, setSoundEffectsEnabled } from './secureKeys';

export type SoundName =
  | 'tap'
  | 'log_success'
  | 'goal_complete'
  | 'streak_evolve'
  | 'timer_done'
  | 'clam_earn'
  | 'shop_buy';

const SOUND_VOLUMES: Record<SoundName, number> = {
  tap: 0.35,
  log_success: 0.55,
  goal_complete: 0.65,
  streak_evolve: 0.72,
  timer_done: 0.75,
  clam_earn: 0.58,
  shop_buy: 0.62,
};

/**
 * Static `require(...)` calls are required by Metro so every WAV file is
 * bundled into iOS/Android builds. Keeping them inside per-key lazy thunks
 * ensures Node/Jest never tries to parse binary WAV files at import time.
 */
const SOUND_LOADERS: Record<SoundName, () => number | null> = {
  tap: () => {
    try {
      return require('../../assets/sounds/tap.wav') as number;
    } catch {
      return null;
    }
  },
  log_success: () => {
    try {
      return require('../../assets/sounds/log_success.wav') as number;
    } catch {
      return null;
    }
  },
  goal_complete: () => {
    try {
      return require('../../assets/sounds/goal_complete.wav') as number;
    } catch {
      return null;
    }
  },
  streak_evolve: () => {
    try {
      return require('../../assets/sounds/streak_evolve.wav') as number;
    } catch {
      return null;
    }
  },
  timer_done: () => {
    try {
      return require('../../assets/sounds/timer_done.wav') as number;
    } catch {
      return null;
    }
  },
  clam_earn: () => {
    try {
      return require('../../assets/sounds/clam_earn.wav') as number;
    } catch {
      return null;
    }
  },
  shop_buy: () => {
    try {
      return require('../../assets/sounds/shop_buy.wav') as number;
    } catch {
      return null;
    }
  },
};

interface AudioPlayerLike {
  volume: number;
  play: () => void;
  seekTo: (seconds: number) => Promise<void>;
  remove?: () => void;
}

interface ExpoAudioLike {
  createAudioPlayer?: (source: number | string) => AudioPlayerLike;
  setAudioModeAsync?: (mode: {
    playsInSilentMode?: boolean;
    interruptionMode?: 'mixWithOthers' | 'doNotMix' | 'duckOthers';
    shouldPlayInBackground?: boolean;
  }) => Promise<void>;
}

interface ExpoHapticsLike {
  selectionAsync?: () => Promise<void>;
  notificationAsync?: (type?: string) => Promise<void>;
  impactAsync?: (style?: string) => Promise<void>;
  NotificationFeedbackType?: {
    Success: string;
    Warning: string;
    Error: string;
  };
  ImpactFeedbackStyle?: {
    Light: string;
    Medium: string;
    Heavy: string;
  };
}

let soundEnabledCache = true;
let soundHydrationStarted = false;
let audioModeConfigured = false;
let cachedAudioMod: ExpoAudioLike | null | undefined;
let cachedHapticsMod: ExpoHapticsLike | null | undefined;

const playerCache = new Map<SoundName, AudioPlayerLike>();

function getAudioModule(): ExpoAudioLike | null {
  if (cachedAudioMod !== undefined) {
    return cachedAudioMod;
  }
  try {
    const mod = require('expo-audio') as ExpoAudioLike;
    if (mod && typeof mod.createAudioPlayer === 'function') {
      cachedAudioMod = mod;
      return cachedAudioMod;
    }
  } catch {
    // Not available in Jest/Node or unsupported runtime.
  }
  cachedAudioMod = null;
  return null;
}

function getHapticsModule(): ExpoHapticsLike | null {
  if (cachedHapticsMod !== undefined) {
    return cachedHapticsMod;
  }
  try {
    const mod = require('expo-haptics') as ExpoHapticsLike;
    if (
      mod &&
      (typeof mod.selectionAsync === 'function' ||
        typeof mod.notificationAsync === 'function' ||
        typeof mod.impactAsync === 'function')
    ) {
      cachedHapticsMod = mod;
      return cachedHapticsMod;
    }
  } catch {
    // Not available in Jest/Node or Web.
  }
  cachedHapticsMod = null;
  return null;
}

function startSoundHydration(): void {
  if (soundHydrationStarted) {
    return;
  }
  soundHydrationStarted = true;
  void getSoundEffectsEnabled()
    .then((enabled) => {
      soundEnabledCache = enabled;
    })
    .catch(() => {
      // Fall back to cached default.
    });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureAudioMode(audio: ExpoAudioLike): Promise<void> {
  if (audioModeConfigured || typeof audio.setAudioModeAsync !== 'function') {
    return;
  }
  audioModeConfigured = true;
  try {
    await audio.setAudioModeAsync({
      playsInSilentMode: false,
      interruptionMode: 'mixWithOthers',
      shouldPlayInBackground: false,
    });
  } catch {
    // Allow playback attempt even if audio mode configuration is unsupported.
  }
}

async function playSound(name: SoundName): Promise<void> {
  if (!getSoundEnabled()) {
    return;
  }
  const audio = getAudioModule();
  if (!audio?.createAudioPlayer) {
    return;
  }
  try {
    await ensureAudioMode(audio);
    let player = playerCache.get(name);
    if (!player) {
      const source = SOUND_LOADERS[name]();
      if (source == null) {
        return;
      }
      player = audio.createAudioPlayer(source);
      player.volume = SOUND_VOLUMES[name];
      playerCache.set(name, player);
    } else {
      player.volume = SOUND_VOLUMES[name];
      if (typeof player.seekTo === 'function') {
        await player.seekTo(0);
      }
    }
    player.play();
  } catch {
    // Never crash UI flows for optional sound effects.
  }
}

async function runHaptic(fn: (haptics: ExpoHapticsLike) => Promise<void> | void): Promise<void> {
  const haptics = getHapticsModule();
  if (!haptics) {
    return;
  }
  try {
    await fn(haptics);
  } catch {
    // Ignore haptic errors on devices/emulators without a vibrator engine.
  }
}

/**
 * Returns whether sound effects are enabled (defaults to `true`).
 * Reads synchronously from the in-memory cache while lazily hydrating from
 * the unified `sound_effects_enabled` secure key.
 */
export function getSoundEnabled(): boolean {
  startSoundHydration();
  return soundEnabledCache;
}

/**
 * Updates and persists the user's sound effects preference via `secureKeys`
 * (`sound_effects_enabled`, cleared by `resetAllLocalData()`).
 */
export async function setSoundEnabled(enabled: boolean): Promise<void> {
  const normalized = Boolean(enabled);
  soundEnabledCache = normalized;
  soundHydrationStarted = true;
  await setSoundEffectsEnabled(normalized);
}

/** Light selection tick + soft tap sound. */
export function playTap(): void {
  void runHaptic((h) => h.selectionAsync?.());
  void playSound('tap');
}

/** Success notification haptic + bright 2-note log chime. */
export function playLogSuccess(): void {
  void runHaptic((h) =>
    h.notificationAsync?.(h.NotificationFeedbackType?.Success ?? 'success'),
  );
  void playSound('log_success');
}

/** Celebratory double haptic burst + 3-note goal complete chime. */
export function playGoalComplete(): void {
  void runHaptic(async (h) => {
    await h.notificationAsync?.(h.NotificationFeedbackType?.Success ?? 'success');
    await sleep(110);
    await h.impactAsync?.(h.ImpactFeedbackStyle?.Medium ?? 'medium');
  });
  void playSound('goal_complete');
}

/** Triumphant triple haptic rhythm + 4-note streak evolution fanfare. */
export function playStreakEvolve(): void {
  void runHaptic(async (h) => {
    await h.impactAsync?.(h.ImpactFeedbackStyle?.Light ?? 'light');
    await sleep(85);
    await h.impactAsync?.(h.ImpactFeedbackStyle?.Medium ?? 'medium');
    await sleep(95);
    await h.notificationAsync?.(h.NotificationFeedbackType?.Success ?? 'success');
  });
  void playSound('streak_evolve');
}

/** Warning + heavy haptic pulse + crisp timer finished tone. */
export function playTimerDone(): void {
  void runHaptic(async (h) => {
    await h.notificationAsync?.(h.NotificationFeedbackType?.Warning ?? 'warning');
    await sleep(100);
    await h.impactAsync?.(h.ImpactFeedbackStyle?.Heavy ?? 'heavy');
  });
  void playSound('timer_done');
}

/** Crisp pearl-clam chime + light haptic pop. */
export function playClamEarn(): void {
  void runHaptic((h) => h.impactAsync?.(h.ImpactFeedbackStyle?.Light ?? 'light'));
  void playSound('clam_earn');
}

/** Cheerful shop purchase double-pop + ascending chime. */
export function playShopBuy(): void {
  void runHaptic(async (h) => {
    await h.impactAsync?.(h.ImpactFeedbackStyle?.Medium ?? 'medium');
    await sleep(80);
    await h.notificationAsync?.(h.NotificationFeedbackType?.Success ?? 'success');
  });
  void playSound('shop_buy');
}
