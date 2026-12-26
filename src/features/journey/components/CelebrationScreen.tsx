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
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { OtterMark, ShareIcon } from '../../../components/AppIcons';
import {
  AchievementBadge,
  ClamIcon,
  Kaki,
  KakiCelebration,
  MilestoneBadge,
  type KakiOutfit,
  type MilestoneDays,
} from '../../../components/kaki';
import { playTap } from '../../../services/feedback';
import { colors, radii, spacing } from '../../../theme/tokens';
import type { NonStreakBadgeId } from '../badges';
import { OUTFITS, type Celebration } from '../engine';
import { useJourney, useKakiLook } from '../look';
import { useReduceMotion } from '../useReduceMotion';
import { Confetti } from './Confetti';
import { Rays } from './Rays';
import { pictureSize, sharePicture } from '../../../services/sharePicture';

/** Each kind of moment has its own colour. White text is readable on all of them. */
const TONES = {
  streak: { back: '#BF3F17', ray: '#AD340F' },
  stage: { back: '#16803C', ray: '#127033' },
  outfit: { back: '#1D4ED8', ray: '#1943BF' },
  badge: { back: '#0F766E', ray: '#0B5C56' },
};

/** Keeps "7 active days" on one line. */
const together = (text: string) => text.replace(/(\d) active (days?)/g, '$1\u00A0active\u00A0$2');

/** Lets the picture for sharing be drawn before it is captured. */
const DRAW_MS = 180;

/**
 * Drawn inside the app's own view, not as a native modal: iOS puts a second
 * modal invisibly behind an open one, where it would block every tap.
 */
export function CelebrationScreen({
  celebration,
  onWear,
  onStartMonth,
  onClose,
}: {
  celebration: Celebration;
  onWear: (outfit: KakiOutfit) => void;
  /** Only when a free month can be started now. */
  onStartMonth?: () => void;
  onClose: () => void;
}) {
  const { title, message, milestone, stage, outfit, outfitNames, badgeId, clamsAwarded, freeMonth } = celebration;
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const look = useKakiLook();
  const { referralStatus, noteShared } = useJourney();
  const reduce = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  const card = useRef<ViewShotRef | null>(null);
  const [sharing, setSharing] = useState(false);
  const small = height < 700;
  const hero = small ? 220 : 300;
  const tone = freeMonth ? TONES.badge : milestone ? TONES.streak : stage ? TONES.stage : outfit ? TONES.outfit : badgeId ? TONES.badge : TONES.outfit;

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
    await new Promise((resolve) => setTimeout(resolve, DRAW_MS));
    try {
      await sharePicture(await card.current?.capture?.(), 'Otterly-Fit.png', title, noteShared);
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
      style={[styles.screen, { backgroundColor: tone.back, opacity: enter.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }) }]}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
    >
      <StatusBar style="light" />
      <View style={[styles.beams, { height: height * 0.68 }]} pointerEvents="none">
        <Rays size={height * 1.7} color={tone.ray} turning={!reduce} />
      </View>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + spacing.lg }]}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}
      >
        <Animated.View
          style={reduce ? null : { transform: [{ scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }] }}
        >
          <View style={styles.card}>
            <View style={styles.hero}>
              <View style={[styles.glow, { width: hero * 0.86, height: hero * 0.86, borderRadius: hero }]} />
              <KakiCelebration
                size={hero}
                pose="cheer"
                mood={milestone || badgeId ? 'proud' : 'wow'}
                stage={look.stage}
                outfit={outfit ?? look.outfit}
                accessory={look.accessory}
                pet={look.pet}
                vibe={look.vibe}
              />
              {milestone ? (
                <View style={styles.badge}>
                  <MilestoneBadge days={milestone as MilestoneDays} size={small ? 74 : 96} />
                </View>
              ) : badgeId ? (
                <View style={styles.badge}>
                  <AchievementBadge badgeId={badgeId as NonStreakBadgeId} size={small ? 74 : 96} />
                </View>
              ) : null}
            </View>
            <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">{title}</Text>
            <Text maxFontSizeMultiplier={1.6} style={styles.message}>{together(message)}</Text>
            {freeMonth && !onStartMonth ? (
              <Text maxFontSizeMultiplier={1.6} style={styles.message}>You’re on Pro now, so we’ll save it for when your plan ends.</Text>
            ) : null}
            {clamsAwarded && clamsAwarded > 0 ? (
              <View style={styles.clamRewardPill}>
                <ClamIcon size={18} />
                <Text maxFontSizeMultiplier={1.4} style={styles.clamRewardText}>+{clamsAwarded} clams</Text>
              </View>
            ) : null}
            {unlocked.length > 0 ? (
              <View style={styles.unlocked}>
                <Text maxFontSizeMultiplier={1.6} style={styles.unlockedText}>{unlocked.length > 2 ? `${unlocked.length} new outfits for Kaki` : `New for Kaki: ${unlocked.join(', ')}`}</Text>
              </View>
            ) : null}
          </View>
        </Animated.View>
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Pressable
          onPress={() => {
            playTap();
            if (onStartMonth) onStartMonth();
            else if (outfit) onWear(outfit);
            else onClose();
          }}
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Text maxFontSizeMultiplier={1.4} style={[styles.primaryText, { color: tone.ray }]}>
            {onStartMonth ? 'Start my free month' : outfit && outfitName ? `Wear the ${outfitName.toLowerCase()}` : 'Keep going'}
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
            <ShareIcon size={18} color={colors.inkInverse} />
            <Text maxFontSizeMultiplier={1.4} style={styles.secondaryText}>Share</Text>
          </Pressable>
          {outfit || onStartMonth ? (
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
      {sharing ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ViewShot ref={card} options={{ format: 'png', quality: 1, ...pictureSize(1080, 1350) }} style={[styles.picture, { backgroundColor: tone.back }]}>
            <View style={styles.pictureHero}>
              <Rays size={760} color={tone.ray} />
              <View style={[styles.glow, styles.pictureGlow]} />
              <Kaki
                size={226}
                pose="cheer"
                mood={milestone || badgeId ? 'proud' : 'wow'}
                stage={look.stage}
                outfit={outfit ?? look.outfit}
                accessory={look.accessory}
                pet={look.pet}
                vibe={look.vibe}
              />
              {milestone ? (
                <View style={styles.pictureBadge}>
                  <MilestoneBadge days={milestone as MilestoneDays} size={92} />
                </View>
              ) : badgeId ? (
                <View style={styles.pictureBadge}>
                  <AchievementBadge badgeId={badgeId as NonStreakBadgeId} size={92} />
                </View>
              ) : null}
            </View>
            <Text allowFontScaling={false} style={styles.pictureTitle}>{title}</Text>
            <Text allowFontScaling={false} style={styles.pictureText}>{together(message)}</Text>
            <View style={styles.brand}>
              <OtterMark size={26} />
              <Text allowFontScaling={false} style={styles.brandText}>Otterly Fit</Text>
              {referralStatus?.code ? (
                <Text allowFontScaling={false} style={styles.brandCode}>· Code: {referralStatus.code}</Text>
              ) : null}
            </View>
          </ViewShot>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFill, zIndex: 100, elevation: 20, overflow: 'hidden' },
  // Centred a third of the way down, behind Kaki, whatever the text below does.
  beams: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: spacing.xl, paddingBottom: spacing.lg },
  card: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.lg },
  hero: { alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  glow: { position: 'absolute', backgroundColor: '#FFF3E2' },
  badge: { position: 'absolute', right: -6, bottom: -6, padding: 5, borderRadius: radii.pill, backgroundColor: '#FFF3E2' },
  title: { fontSize: 38, lineHeight: 44, fontWeight: '800', letterSpacing: -1, color: colors.inkInverse, textAlign: 'center' },
  message: { maxWidth: 310, fontSize: 17, lineHeight: 24, fontWeight: '500', color: colors.inkInverse, textAlign: 'center' },
  unlocked: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.inkInverse },
  unlockedText: { fontSize: 15, lineHeight: 21, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  clamRewardPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: 7, borderRadius: radii.pill, backgroundColor: '#FFF6E6' },
  clamRewardText: { fontSize: 15, fontWeight: '800', color: '#92400E' },
  brandCode: { fontSize: 13, fontWeight: '700', color: 'rgba(255,255,255,0.88)', marginLeft: 2 },
  actions: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm },
  primary: { minHeight: 54, borderRadius: radii.md, backgroundColor: colors.inkInverse, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  primaryText: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  secondary: { flex: 1, minHeight: 48, flexDirection: 'row', gap: spacing.sm, borderRadius: radii.md, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  secondaryText: { fontSize: 15, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.7 },
  // The shared picture: 4 by 5, so it fits a post or a story.
  offscreen: { position: 'absolute', left: -2000, top: 0 },
  picture: { width: 360, height: 450, alignItems: 'center', overflow: 'hidden', paddingTop: 34, paddingHorizontal: 26 },
  pictureHero: { width: 250, height: 230, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  pictureGlow: { width: 232, height: 232, borderRadius: 116 },
  pictureBadge: { position: 'absolute', right: -10, bottom: -12, padding: 4, borderRadius: radii.pill, backgroundColor: '#FFF3E2' },
  pictureTitle: { fontSize: 35, lineHeight: 40, fontWeight: '800', letterSpacing: -0.9, color: colors.inkInverse, textAlign: 'center' },
  pictureText: { marginTop: 6, fontSize: 16, lineHeight: 22, fontWeight: '500', color: colors.inkInverse, textAlign: 'center' },
  brand: { position: 'absolute', bottom: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandText: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3, color: colors.inkInverse },
});
