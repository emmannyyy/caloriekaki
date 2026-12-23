import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Alert,
  Animated,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { ShareIcon } from '../../../components/AppIcons';
import { Kaki, type KakiOutfit } from '../../../components/kaki';
import { playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing } from '../../../theme/tokens';
import { OUTFITS, type Celebration } from '../engine';
import { useKakiLook } from '../look';
import { useReduceMotion } from '../useReduceMotion';
import { Confetti } from './Confetti';
import { MilestoneBadge } from './MilestoneBadge';

/**
 * Drawn inside the app's own view, not as a native modal: iOS puts a second
 * modal invisibly behind an open one, where it would block every tap.
 */
export function CelebrationScreen({
  celebration,
  onWear,
  onClose,
}: {
  celebration: Celebration;
  onWear: (outfit: KakiOutfit) => void;
  onClose: () => void;
}) {
  const { title, message, milestone, stage, outfit, outfitNames } = celebration;
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const look = useKakiLook();
  const reduce = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  const card = useRef<ViewShotRef | null>(null);
  const [sharing, setSharing] = useState(false);
  const small = height < 700;

  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${title} ${message}`);
  }, [message, title]);

  useEffect(() => {
    const animation = reduce
      ? Animated.timing(enter, { toValue: 1, duration: 200, useNativeDriver: true })
      : Animated.spring(enter, { toValue: 1, friction: 6, tension: 60, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [enter, reduce]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const share = async () => {
    if (sharing) return;
    playTap();
    setSharing(true);
    try {
      const uri = await card.current?.capture?.();
      const Sharing = await import('expo-sharing');
      if (!uri || !(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable');
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: title });
    } catch {
      Alert.alert('Couldn’t share that', 'Please try again in a moment.');
    } finally {
      setSharing(false);
    }
  };

  const outfitName = OUTFITS.find((entry) => entry.id === outfit)?.name;
  // The title and message already name the milestone, the stage and a lone outfit.
  const unlocked = milestone || stage || outfitNames.length > 1 ? outfitNames : [];

  return (
    <Animated.View
      style={[styles.screen, { opacity: enter.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }) }]}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + spacing.lg }]}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}
      >
        <Animated.View
          style={reduce ? null : { transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] }}
        >
          <ViewShot ref={card} options={{ format: 'png', quality: 1 }} style={styles.card}>
            <View style={styles.hero}>
              <Kaki
                size={small ? 168 : 220}
                pose="cheer"
                mood={milestone ? 'proud' : 'wow'}
                stage={look.stage}
                outfit={outfit ?? look.outfit}
                animated
              />
              {milestone ? (
                <View style={styles.badge}>
                  <MilestoneBadge days={milestone} size={small ? 68 : 80} />
                </View>
              ) : null}
            </View>
            <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">{title}</Text>
            <Text maxFontSizeMultiplier={1.6} style={styles.message}>{message}</Text>
            {unlocked.length > 0 ? (
              <View style={styles.unlocked}>
                <Text maxFontSizeMultiplier={1.6} style={styles.unlockedText}>New for Kaki: {unlocked.join(', ')}</Text>
              </View>
            ) : null}
            <Text maxFontSizeMultiplier={1.2} style={styles.brand}>Otterly Fit</Text>
          </ViewShot>
        </Animated.View>
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Pressable
          onPress={() => {
            playTap();
            if (outfit) onWear(outfit);
            else onClose();
          }}
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Text maxFontSizeMultiplier={1.4} style={styles.primaryText}>
            {outfit && outfitName ? `Wear the ${outfitName.toLowerCase()}` : 'Keep going'}
          </Text>
        </Pressable>
        <View style={styles.row}>
          <Pressable
            onPress={() => void share()}
            disabled={sharing}
            style={({ pressed }) => [styles.secondary, (pressed || sharing) && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Share this"
          >
            <ShareIcon size={18} color={colors.ink} />
            <Text maxFontSizeMultiplier={1.4} style={styles.secondaryText}>Share</Text>
          </Pressable>
          {outfit ? (
            <Pressable
              onPress={() => {
                playTap();
                onClose();
              }}
              style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text maxFontSizeMultiplier={1.4} style={styles.secondaryText}>Maybe later</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <Confetti />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, zIndex: 100, elevation: 20, backgroundColor: colors.background },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.xl, paddingBottom: spacing.lg },
  // Has its own background so the shared picture isn't see-through.
  card: { alignItems: 'center', gap: spacing.md, padding: spacing.lg, backgroundColor: colors.background },
  hero: { alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: -26, bottom: -4 },
  title: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, color: colors.ink, textAlign: 'center' },
  message: { fontSize: 17, lineHeight: 24, color: colors.inkSecondary, textAlign: 'center' },
  unlocked: { alignSelf: 'stretch', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: radii.lg, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder },
  unlockedText: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.primaryDark, textAlign: 'center' },
  brand: { marginTop: spacing.xs, fontSize: 13, lineHeight: 17, fontWeight: '700', color: colors.inkMuted },
  actions: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  primary: { minHeight: 54, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg, ...shadows.button },
  primaryText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse, textAlign: 'center' },
  secondary: { flex: 1, minHeight: 48, flexDirection: 'row', gap: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  secondaryText: { fontSize: 15, fontWeight: '600', color: colors.ink },
  pressed: { opacity: 0.7 },
});
