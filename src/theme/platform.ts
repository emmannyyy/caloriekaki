import { Platform } from 'react-native';
import { colors } from './tokens';

/**
 * Android does not render React Native `presentationStyle="pageSheet"` as an inset iOS sheet;
 * modals span edge-to-edge under the status bar, so apply the top safe-area inset on Android only.
 */
export function pageSheetTopInset(top: number): number {
  return Platform.OS === 'android' ? top : 0;
}

/** Native Android touch ripple; undefined on iOS so iOS retains pressed-opacity styling. */
export function androidRipple(color: string = colors.surfacePressed) {
  return Platform.OS === 'android' ? { color, borderless: false } : undefined;
}

/** KeyboardAvoidingView behavior suited for Android 15/16 edge-to-edge resize. */
export const modalKeyboardBehavior: 'padding' | undefined =
  Platform.OS === 'ios' ? 'padding' : 'padding';
