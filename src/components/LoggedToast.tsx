import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { CheckIcon, TrashIcon } from './AppIcons';

export interface LoggedToastProps {
  title: string;
  detail: string;
  /** Something went away rather than being logged. */
  removed?: boolean;
  onUndo?: () => void;
  onDone: () => void;
}

/** Brief confirmation after logging or deleting, with a way back. */
export function LoggedToast({ title, detail, removed = false, onUndo, onDone }: LoggedToastProps) {
  const insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${title}. ${detail}`);
    const animation = Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 320, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }),
      Animated.delay(onUndo ? 4500 : 2400),
      Animated.timing(progress, { toValue: 0, duration: 220, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    animation.start(({ finished }) => finished && onDone());
    return () => animation.stop();
    // Restart only for a new message, not when a parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, title]);

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.toast,
        {
          // Above the tab bar: in reach of a thumb, and clear of the streak and Kaki.
          bottom: Math.max(insets.bottom, 10) + 88,
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }],
        },
      ]}
    >
      <View style={[styles.icon, removed && styles.iconRemoved]}>
        {removed ? <TrashIcon size={18} color="#FFFFFF" /> : <CheckIcon size={18} color="#FFFFFF" strokeWidth={3} />}
      </View>
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
      </View>
      {onUndo ? (
        <Pressable onPress={onUndo} hitSlop={8} style={styles.undo} accessibilityRole="button">
          <Text style={styles.undoText}>Undo</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.xl,
    backgroundColor: colors.ink,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  icon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.protein, alignItems: 'center', justifyContent: 'center' },
  iconRemoved: { backgroundColor: 'rgba(255,255,255,0.18)' },
  copy: { flex: 1 },
  undo: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md },
  undoText: { color: '#FFB59B', fontSize: 15, fontWeight: '700' },
  title: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '700' },
  detail: { color: 'rgba(255,255,255,0.78)', fontSize: 14, lineHeight: 19, ...tabularNums },
});
