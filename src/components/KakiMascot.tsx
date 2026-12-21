import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { BiologicalSex, MascotStyle } from '../types';
import { CheckIcon, FlameIcon, XIcon } from './AppIcons';

export type { MascotStyle } from '../types';

export type MascotMood = 'happy' | 'cheering' | 'hungry' | 'sleepy' | 'proud';

export type MascotUpgradeId =
  | 'none'
  | 'terracotta_ring'
  | 'emerald_aura'
  | 'golden_halo'
  | 'champion_crown';

export interface MascotStyleMeta {
  id: MascotStyle;
  label: string;
  subtitle: string;
  accentColor: string;
  badgeBg: string;
}

export const MASCOT_STYLE_META: Record<MascotStyle, MascotStyleMeta> = {
  male: {
    id: 'male',
    label: 'Warrior',
    subtitle: 'Buff & armored',
    accentColor: colors.primary,
    badgeBg: colors.primarySoft,
  },
  female: {
    id: 'female',
    label: 'Cheeky',
    subtitle: 'Fit & playful',
    accentColor: '#C2416C',
    badgeBg: '#FDF2F6',
  },
  majestic: {
    id: 'majestic',
    label: 'Majestic',
    subtitle: 'Celestial & calm',
    accentColor: '#0F766E',
    badgeBg: '#EEFBF9',
  },
};

export const MASCOT_STYLE_ORDER: readonly MascotStyle[] = [
  'male',
  'female',
  'majestic',
] as const;

export interface MascotUpgradeMeta {
  id: MascotUpgradeId;
  label: string;
  shortLabel: string;
  description: string;
  minDays: number;
  ringColor: string;
  glowColor: string;
  badgeBg: string;
}

export const MASCOT_UPGRADES: readonly MascotUpgradeMeta[] = [
  {
    id: 'none',
    label: 'Clean Studio',
    shortLabel: 'Clean',
    description: 'Pure studio portrait on warm cream.',
    minDays: 0,
    ringColor: colors.borderStrong,
    glowColor: 'transparent',
    badgeBg: colors.surfaceSubtle,
  },
  {
    id: 'terracotta_ring',
    label: 'Chilli Energy Ring',
    shortLabel: 'Chilli Ring',
    description: 'Animated terracotta ring for early momentum.',
    minDays: 3,
    ringColor: colors.primary,
    glowColor: '#F6D2C5',
    badgeBg: colors.primarySoft,
  },
  {
    id: 'emerald_aura',
    label: 'Pandan Power Glow',
    shortLabel: 'Pandan Glow',
    description: 'Twin pandan aura with corner glints.',
    minDays: 7,
    ringColor: colors.protein,
    glowColor: '#CBE6D4',
    badgeBg: colors.proteinSoft,
  },
  {
    id: 'golden_halo',
    label: 'Golden Finisher Halo',
    shortLabel: 'Golden Halo',
    description: 'Radiant golden halo celebrating consistency.',
    minDays: 14,
    ringColor: '#D4A017',
    glowColor: '#FEF08A',
    badgeBg: '#FCF7E8',
  },
  {
    id: 'champion_crown',
    label: 'Legend Sparkle Crest',
    shortLabel: 'Legend Crest',
    description: 'Crowned frame with orbiting starlight sparkles.',
    minDays: 30,
    ringColor: '#C99210',
    glowColor: '#FDE68A',
    badgeBg: '#FEF8E3',
  },
] as const;

const VALID_UPGRADES: readonly MascotUpgradeId[] = [
  'none',
  'terracotta_ring',
  'emerald_aura',
  'golden_halo',
  'champion_crown',
] as const;

export function isMascotUpgradeId(value: string | null | undefined): value is MascotUpgradeId {
  return typeof value === 'string' && (VALID_UPGRADES as readonly string[]).includes(value);
}

export function resolveMascotStyleFromSex(
  sex?: BiologicalSex | 'prefer_not_to_say' | string | null,
): MascotStyle {
  if (sex === 'male') return 'male';
  if (sex === 'female') return 'female';
  return 'majestic';
}

export interface MascotStage {
  stage: 1 | 2 | 3 | 4 | 5;
  name: string;
  tagline: string;
  minDays: number;
  nextMinDays: number | null;
  accentColor: string;
  badgeBg: string;
}

/**
 * Default backwards-compatible stage metadata (preserved for existing tests).
 */
export const MASCOT_STAGES: readonly MascotStage[] = [
  {
    stage: 1,
    name: 'Baby Kaki',
    tagline: 'Sleepy Bishan otter pup just waking up to your routine.',
    minDays: 0,
    nextMinDays: 3,
    accentColor: colors.primary,
    badgeBg: colors.primarySoft,
  },
  {
    stage: 2,
    name: 'Kopitiam Kaki',
    tagline: 'Sipping kopi-o kosong and building a daily tracking habit.',
    minDays: 3,
    nextMinDays: 7,
    accentColor: colors.carbs,
    badgeBg: colors.carbsSoft,
  },
  {
    stage: 3,
    name: 'Hawker Hustler',
    tagline: 'Balancing hawker meals with steady workouts every week.',
    minDays: 7,
    nextMinDays: 14,
    accentColor: colors.protein,
    badgeBg: colors.proteinSoft,
  },
  {
    stage: 4,
    name: 'Hybrid Athlete',
    tagline: 'Consistency unlocked — wearing a gleaming finisher medal.',
    minDays: 14,
    nextMinDays: 30,
    accentColor: '#B8860B',
    badgeBg: '#FCF7E8',
  },
  {
    stage: 5,
    name: 'Golden Legend',
    tagline: 'Crowned Singapore otter legend. Unstoppable discipline.',
    minDays: 30,
    nextMinDays: null,
    accentColor: '#C99210',
    badgeBg: '#FEF8E3',
  },
] as const;

const STYLE_STAGE_COPY: Record<
  MascotStyle,
  Record<MascotStage['stage'], { name: string; tagline: string }>
> = {
  male: {
    1: {
      name: 'Rookie Pup',
      tagline: 'Fresh headband, starter dumbbell, ready to build the streak.',
    },
    2: {
      name: 'Gym Kaki',
      tagline: 'Showing up daily and earning momentum rep by rep.',
    },
    3: {
      name: 'Iron Hustler',
      tagline: 'Balanced fuel, disciplined sessions, armour taking shape.',
    },
    4: {
      name: 'Hybrid Knight',
      tagline: 'Battle-tested consistency across food, lifts, and conditioning.',
    },
    5: {
      name: 'Golden Titan',
      tagline: 'Crowned guardian of strength. Unshakeable daily discipline.',
    },
  },
  female: {
    1: {
      name: 'Spark Pup',
      tagline: 'Bright energy and first steps into a feel-good daily rhythm.',
    },
    2: {
      name: 'Kopi Cutie',
      tagline: 'Kopi-o kosong in hand, stacking calm and steady wins.',
    },
    3: {
      name: 'Pilates & Power',
      tagline: 'Strong, playful, and glowing through balanced training weeks.',
    },
    4: {
      name: 'Valkyrie Vibe',
      tagline: 'Effortless grace backed by two straight weeks of showing up.',
    },
    5: {
      name: 'Golden Icon',
      tagline: 'Radiant legend status. Confident, unstoppable, iconic.',
    },
  },
  majestic: {
    1: {
      name: 'Starlit Pup',
      tagline: 'Quiet curiosity awakening under soft morning light.',
    },
    2: {
      name: 'Wind Walker',
      tagline: 'Moving gently with the day, turning small logs into flow.',
    },
    3: {
      name: 'Jade Guardian',
      tagline: 'Steadfast balance between nourishment, rest, and movement.',
    },
    4: {
      name: 'Celestial Sovereign',
      tagline: 'Wreathed in jade and gold for rare two-week composure.',
    },
    5: {
      name: 'Astral Legend',
      tagline: 'Timeless mastery of habit and calm daily presence.',
    },
  },
};

function getStageForStyle(base: MascotStage, style?: MascotStyle): MascotStage {
  if (!style) return base;
  const copy = STYLE_STAGE_COPY[style]?.[base.stage];
  if (!copy) return base;
  return {
    ...base,
    name: copy.name,
    tagline: copy.tagline,
  };
}

export interface MascotEvolution {
  current: MascotStage;
  next: MascotStage | null;
  daysToNext: number;
  progressPct: number;
}

export function getMascotEvolution(
  streakDays: number,
  style?: MascotStyle,
): MascotEvolution {
  const safeDays = Number.isFinite(streakDays)
    ? Math.max(0, Math.floor(streakDays))
    : 0;

  let currentIndex = 0;
  for (let i = 0; i < MASCOT_STAGES.length; i += 1) {
    if (safeDays >= MASCOT_STAGES[i].minDays) {
      currentIndex = i;
    }
  }

  const current = getStageForStyle(MASCOT_STAGES[currentIndex], style);
  const next =
    currentIndex < MASCOT_STAGES.length - 1
      ? getStageForStyle(MASCOT_STAGES[currentIndex + 1], style)
      : null;

  if (!next) {
    return { current, next: null, daysToNext: 0, progressPct: 100 };
  }

  const span = Math.max(1, next.minDays - current.minDays);
  const completed = Math.max(0, safeDays - current.minDays);
  const daysToNext = Math.max(0, next.minDays - safeDays);
  const progressPct = Math.max(0, Math.min(100, Math.round((completed / span) * 100)));

  return { current, next, daysToNext, progressPct };
}

/* -------------------------------------------------------------------------- */
/*  Lazy static studio portrait loader (Metro-safe & Jest-safe)               */
/* -------------------------------------------------------------------------- */

const PORTRAIT_CACHE = new Map<string, ImageSourcePropType | null>();

function getMascotPortrait(
  style: MascotStyle,
  stage: MascotStage['stage'],
): ImageSourcePropType | null {
  const cacheKey = `${style}:${stage}`;
  if (PORTRAIT_CACHE.has(cacheKey)) {
    return PORTRAIT_CACHE.get(cacheKey) ?? null;
  }

  let source: ImageSourcePropType | null = null;
  try {
    switch (cacheKey) {
      case 'male:1':
        source = require('../../assets/mascots/male/stage_1.jpg');
        break;
      case 'male:2':
        source = require('../../assets/mascots/male/stage_2.jpg');
        break;
      case 'male:3':
        source = require('../../assets/mascots/male/stage_3.jpg');
        break;
      case 'male:4':
        source = require('../../assets/mascots/male/stage_4.jpg');
        break;
      case 'male:5':
        source = require('../../assets/mascots/male/stage_5.jpg');
        break;
      case 'female:1':
        source = require('../../assets/mascots/female/stage_1.jpg');
        break;
      case 'female:2':
        source = require('../../assets/mascots/female/stage_2.jpg');
        break;
      case 'female:3':
        source = require('../../assets/mascots/female/stage_3.jpg');
        break;
      case 'female:4':
        source = require('../../assets/mascots/female/stage_4.jpg');
        break;
      case 'female:5':
        source = require('../../assets/mascots/female/stage_5.jpg');
        break;
      case 'majestic:1':
        source = require('../../assets/mascots/majestic/stage_1.jpg');
        break;
      case 'majestic:2':
        source = require('../../assets/mascots/majestic/stage_2.jpg');
        break;
      case 'majestic:3':
        source = require('../../assets/mascots/majestic/stage_3.jpg');
        break;
      case 'majestic:4':
        source = require('../../assets/mascots/majestic/stage_4.jpg');
        break;
      case 'majestic:5':
        source = require('../../assets/mascots/majestic/stage_5.jpg');
        break;
      default:
        source = null;
        break;
    }
  } catch {
    source = null;
  }

  PORTRAIT_CACHE.set(cacheKey, source);
  return source;
}

/* -------------------------------------------------------------------------- */
/*  Palette & SVG helpers for optional cosmetic overlays                      */
/* -------------------------------------------------------------------------- */

const STUDIO_CREAM = '#FCFAF7';
const GOLD = '#EAB308';
const GOLD_DEEP = '#B8860B';
const GOLD_SOFT = '#FEF08A';

function SparkleStar({
  cx,
  cy,
  r,
  fill,
  opacity = 1,
}: {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  opacity?: number;
}) {
  const inner = r * 0.28;
  const d = [
    `M ${cx} ${cy - r}`,
    `Q ${cx + inner} ${cy - inner} ${cx + r} ${cy}`,
    `Q ${cx + inner} ${cy + inner} ${cx} ${cy + r}`,
    `Q ${cx - inner} ${cy + inner} ${cx - r} ${cy}`,
    `Q ${cx - inner} ${cy - inner} ${cx} ${cy - r}`,
    'Z',
  ].join(' ');
  return <Path d={d} fill={fill} opacity={opacity} />;
}

function LockIcon({ size = 13, color = colors.inkMuted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5} y={10.5} width={14} height={10} rx={2.5} stroke={color} strokeWidth={2} />
      <Path
        d="M 8 10.5 V 7.5 A 4 4 0 0 1 16 7.5 V 10.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function UpgradeBadgeIcon({
  upgradeId,
  size = 18,
}: {
  upgradeId: MascotUpgradeId;
  size?: number;
}) {
  switch (upgradeId) {
    case 'terracotta_ring':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={8.5} stroke={colors.primary} strokeWidth={2.4} />
          <Circle cx={12} cy={12} r={4.5} stroke={colors.primary} strokeWidth={1.4} opacity={0.45} />
          <SparkleStar cx={18} cy={6} r={3} fill={colors.primary} />
        </Svg>
      );
    case 'emerald_aura':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={9} stroke={colors.protein} strokeWidth={2} strokeDasharray="4 3" />
          <Circle cx={12} cy={12} r={5.6} fill={colors.proteinSoft} stroke={colors.protein} strokeWidth={1.5} />
          <SparkleStar cx={12} cy={12} r={3} fill={colors.protein} />
        </Svg>
      );
    case 'golden_halo':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Circle cx={12} cy={12} r={8.6} stroke="#D4A017" strokeWidth={2.3} />
          <SparkleStar cx={12} cy={5} r={2.8} fill={GOLD} />
          <SparkleStar cx={19} cy={14} r={2.3} fill={GOLD_DEEP} />
        </Svg>
      );
    case 'champion_crown':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Path
            d="M 4 17 L 5.5 8 L 9.5 12 L 12 6 L 14.5 12 L 18.5 8 L 20 17 Z"
            fill={GOLD}
            stroke={GOLD_DEEP}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
          <Rect x={4.5} y={16.5} width={15} height={2.5} rx={1.25} fill={GOLD_DEEP} />
        </Svg>
      );
    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <Rect
            x={4.5}
            y={4.5}
            width={15}
            height={15}
            rx={5}
            stroke={colors.inkMuted}
            strokeWidth={1.8}
          />
          <Circle cx={12} cy={12} r={2.5} fill={colors.inkMuted} opacity={0.5} />
        </Svg>
      );
  }
}

function getEffectiveUpgrade(
  upgrade: MascotUpgradeId | undefined,
  stage: MascotStage['stage'],
): MascotUpgradeId {
  if (upgrade && upgrade !== 'none') return upgrade;
  if (upgrade === 'none') return 'none';
  if (stage === 5) return 'golden_halo';
  return 'none';
}

function UpgradeSvgOverlay({
  upgrade,
  size,
}: {
  upgrade: MascotUpgradeId;
  size: number;
}) {
  if (upgrade === 'none') return null;
  const rx = 25;

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    >
      <Defs>
        <LinearGradient id="ckGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={GOLD_SOFT} />
          <Stop offset="45%" stopColor={GOLD} />
          <Stop offset="100%" stopColor={GOLD_DEEP} />
        </LinearGradient>
        <LinearGradient id="ckTerracottaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#F88E68" />
          <Stop offset="100%" stopColor={colors.primaryDark} />
        </LinearGradient>
        <LinearGradient id="ckEmeraldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#4ADE80" />
          <Stop offset="100%" stopColor="#0F5F2B" />
        </LinearGradient>
      </Defs>

      {upgrade === 'terracotta_ring' && (
        <>
          <Rect
            x={2.5}
            y={2.5}
            width={95}
            height={95}
            rx={rx}
            stroke="url(#ckTerracottaGrad)"
            strokeWidth={3.4}
          />
          <Rect
            x={6.5}
            y={6.5}
            width={87}
            height={87}
            rx={rx - 3}
            stroke={colors.primary}
            strokeWidth={1}
            strokeDasharray="6 5"
            opacity={0.42}
          />
          <SparkleStar cx={87} cy={13} r={5.4} fill={colors.primary} opacity={0.9} />
        </>
      )}

      {upgrade === 'emerald_aura' && (
        <>
          <Rect
            x={2.2}
            y={2.2}
            width={95.6}
            height={95.6}
            rx={rx}
            stroke="url(#ckEmeraldGrad)"
            strokeWidth={3.2}
          />
          <Rect
            x={6.8}
            y={6.8}
            width={86.4}
            height={86.4}
            rx={rx - 3.5}
            stroke="#4ADE80"
            strokeWidth={1.1}
            strokeDasharray="8 6"
            opacity={0.62}
          />
          <SparkleStar cx={14} cy={14} r={5.2} fill={colors.protein} opacity={0.88} />
          <SparkleStar cx={87} cy={86} r={4.6} fill="#22C55E" opacity={0.82} />
        </>
      )}

      {upgrade === 'golden_halo' && (
        <>
          <Rect
            x={2}
            y={2}
            width={96}
            height={96}
            rx={rx}
            stroke="url(#ckGoldGrad)"
            strokeWidth={3.6}
          />
          <Rect
            x={6.5}
            y={6.5}
            width={87}
            height={87}
            rx={rx - 3.5}
            stroke={GOLD}
            strokeWidth={1.1}
            strokeDasharray="5 5"
            opacity={0.55}
          />
          <SparkleStar cx={14} cy={16} r={6} fill={GOLD} opacity={0.95} />
          <SparkleStar cx={86} cy={14} r={5.4} fill={GOLD_SOFT} opacity={0.96} />
          <SparkleStar cx={85} cy={84} r={4.2} fill={GOLD_DEEP} opacity={0.82} />
        </>
      )}

      {upgrade === 'champion_crown' && (
        <>
          <Rect
            x={2}
            y={2}
            width={96}
            height={96}
            rx={rx}
            stroke="url(#ckGoldGrad)"
            strokeWidth={4}
          />
          <SparkleStar cx={12} cy={22} r={5.8} fill={GOLD} opacity={0.94} />
          <SparkleStar cx={89} cy={24} r={5.4} fill={GOLD} opacity={0.94} />
          <SparkleStar cx={13} cy={80} r={4.4} fill={colors.primary} opacity={0.8} />
          <SparkleStar cx={86} cy={82} r={4.6} fill={GOLD_DEEP} opacity={0.85} />
        </>
      )}
    </Svg>
  );
}

function ChampionCrownBadge({ size }: { size: number }) {
  const crownW = Math.max(16, Math.round(size * 0.34));
  const crownH = Math.round(crownW * 0.62);
  return (
    <View
      pointerEvents="none"
      style={[
        styles.crownCrest,
        {
          top: -Math.round(crownH * 0.44),
          width: crownW,
          height: crownH,
        },
      ]}
    >
      <Svg width={crownW} height={crownH} viewBox="0 0 36 22" fill="none">
        <Path
          d="M 3 18 L 5 5 L 13 11 L 18 2 L 23 11 L 31 5 L 33 18 Z"
          fill={GOLD}
          stroke={GOLD_DEEP}
          strokeWidth={1.9}
          strokeLinejoin="round"
        />
        <Rect x={4} y={16.5} width={28} height={3.5} rx={1.75} fill={GOLD_DEEP} />
        <Circle cx={18} cy={12} r={2.2} fill={colors.primary} />
      </Svg>
    </View>
  );
}

function StudioPortrait({
  style,
  stage,
  size,
  locked = false,
}: {
  style: MascotStyle;
  stage: MascotStage['stage'];
  size: number;
  locked?: boolean;
}) {
  const source = getMascotPortrait(style, stage);
  const borderRadius = Math.round(size * 0.24);

  return (
    <View
      style={[
        styles.portraitFrame,
        {
          width: size,
          height: size,
          borderRadius,
        },
      ]}
    >
      {source ? (
        <Image
          source={source}
          resizeMode="cover"
          style={[
            styles.portraitImage,
            {
              width: size,
              height: size,
              borderRadius,
            },
            locked && styles.portraitImageLocked,
          ]}
        />
      ) : (
        <View style={styles.portraitFallback}>
          <Text style={styles.portraitFallbackText}>K</Text>
        </View>
      )}
      {locked && (
        <View style={[styles.lockedVeil, { borderRadius }]}>
          <View style={styles.lockedIconBubble}>
            <LockIcon size={Math.max(12, Math.round(size * 0.22))} color={colors.inkSecondary} />
          </View>
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Public animated <KakiMascot />                                            */
/* -------------------------------------------------------------------------- */

export interface KakiMascotProps {
  streakDays: number;
  style?: MascotStyle;
  upgrade?: MascotUpgradeId;
  mood?: MascotMood;
  size?: number;
  animated?: boolean;
  containerStyle?: StyleProp<ViewStyle>;
}

export function KakiMascot({
  streakDays,
  style: mascotStyle = 'majestic',
  upgrade,
  mood = 'happy',
  size = 80,
  animated = true,
  containerStyle,
}: KakiMascotProps) {
  const { current } = getMascotEvolution(streakDays, mascotStyle);
  const activeUpgrade = getEffectiveUpgrade(upgrade, current.stage);
  const hasAura = activeUpgrade !== 'none' || current.stage >= 4;
  const floatAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0.68)).current;

  useEffect(() => {
    if (!animated) {
      floatAnim.setValue(0);
      glowAnim.setValue(1);
      return;
    }

    const bobLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: 1,
          duration: mood === 'cheering' ? 860 : 1380,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: mood === 'cheering' ? 860 : 1380,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    bobLoop.start();

    let pulseLoop: Animated.CompositeAnimation | null = null;
    if (hasAura) {
      pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(glowAnim, {
            toValue: 1,
            duration: 1180,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(glowAnim, {
            toValue: 0.48,
            duration: 1180,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );
      pulseLoop.start();
    } else {
      glowAnim.setValue(0);
    }

    return () => {
      bobLoop.stop();
      pulseLoop?.stop();
    };
  }, [animated, floatAnim, glowAnim, hasAura, mood]);

  const peakLift = size <= 36 ? -1.5 : mood === 'cheering' ? -3.5 : -2.6;
  const translateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, peakLift],
  });
  const scaleY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.02],
  });
  const scaleX = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.99],
  });

  const frameRadius = Math.round(size * 0.24);
  const upgradeMeta =
    MASCOT_UPGRADES.find((u) => u.id === activeUpgrade) ?? MASCOT_UPGRADES[0];
  const showMoodDot = (mood === 'cheering' || mood === 'proud') && size >= 34;
  const moodDotSize = Math.max(8, Math.round(size * 0.16));

  return (
    <View style={[styles.mascotWrap, { width: size, height: size }, containerStyle]}>
      {hasAura && animated && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.auraPulseRing,
            {
              width: size + 6,
              height: size + 6,
              borderRadius: frameRadius + 4,
              borderColor:
                activeUpgrade !== 'none'
                  ? upgradeMeta.ringColor
                  : current.stage === 5
                    ? GOLD
                    : GOLD_DEEP,
              opacity: glowAnim,
            },
          ]}
        />
      )}

      <Animated.View
        style={[
          styles.mascotAnimatedInner,
          {
            width: size,
            height: size,
            borderRadius: frameRadius,
            transform: [{ translateY }, { scaleX }, { scaleY }],
          },
        ]}
      >
        <View
          style={[
            styles.mascotSurface,
            {
              width: size,
              height: size,
              borderRadius: frameRadius,
              borderColor:
                activeUpgrade !== 'none'
                  ? upgradeMeta.ringColor + '66'
                  : colors.border,
            },
          ]}
        >
          <StudioPortrait style={mascotStyle} stage={current.stage} size={size} />
        </View>

        <UpgradeSvgOverlay upgrade={activeUpgrade} size={size} />

        {activeUpgrade === 'champion_crown' && size >= 40 && (
          <ChampionCrownBadge size={size} />
        )}

        {showMoodDot && (
          <View
            pointerEvents="none"
            style={[
              styles.moodIndicator,
              {
                width: moodDotSize,
                height: moodDotSize,
                borderRadius: moodDotSize / 2,
                backgroundColor: mood === 'cheering' ? colors.protein : GOLD,
                borderWidth: size >= 64 ? 2 : 1.5,
              },
            ]}
          />
        )}
      </Animated.View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Companion banner card for TodayScreen                                     */
/* -------------------------------------------------------------------------- */

export interface MascotBannerCardProps {
  streakDays: number;
  style?: MascotStyle;
  upgrade?: MascotUpgradeId;
  mood?: MascotMood;
  speechLine: string;
  onPress?: () => void;
  containerStyle?: StyleProp<ViewStyle>;
}

export function MascotBannerCard({
  streakDays,
  style: mascotStyle = 'majestic',
  upgrade = 'none',
  mood = 'happy',
  speechLine,
  onPress,
  containerStyle,
}: MascotBannerCardProps) {
  const safeDays = Math.max(0, Math.floor(Number.isFinite(streakDays) ? streakDays : 0));
  const { current, next, daysToNext, progressPct } = getMascotEvolution(safeDays, mascotStyle);
  const styleMeta = MASCOT_STYLE_META[mascotStyle];

  const content = (
    <View style={styles.bannerRow}>
      <View
        style={[
          styles.bannerAvatarFrame,
          {
            backgroundColor: STUDIO_CREAM,
            borderColor: current.accentColor + '30',
          },
        ]}
      >
        <KakiMascot
          streakDays={safeDays}
          style={mascotStyle}
          upgrade={upgrade}
          mood={mood}
          size={64}
        />
      </View>

      <View style={styles.bannerContent}>
        <View style={styles.bannerMetaRow}>
          <View style={[styles.stageBadge, { backgroundColor: current.badgeBg }]}>
            <View
              style={[styles.stageDot, { backgroundColor: current.accentColor }]}
            />
            <Text style={[styles.stageBadgeText, { color: current.accentColor }]}>
              {styleMeta.label} · {current.name}
            </Text>
          </View>

          <View style={styles.streakMiniPill}>
            <FlameIcon size={12} color={colors.primary} />
            <Text style={styles.streakMiniText}>{safeDays}d</Text>
          </View>
        </View>

        <View style={styles.speechBubble}>
          <Text style={styles.speechText} numberOfLines={2}>
            {speechLine}
          </Text>
        </View>

        <View style={styles.progressSection}>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${progressPct}%`,
                  backgroundColor: current.accentColor,
                },
              ]}
            />
          </View>
          <Text style={styles.progressHint} numberOfLines={1}>
            {next
              ? `${daysToNext} ${daysToNext === 1 ? 'day' : 'days'} to ${next.name}`
              : 'Max evolution reached'}
          </Text>
        </View>
      </View>
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${current.name}, ${safeDays} day streak. Tap to customise Kaki and view evolutions.`}
        style={({ pressed }) => [
          styles.bannerCard,
          pressed && styles.bannerCardPressed,
          containerStyle,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[styles.bannerCard, containerStyle]}>{content}</View>;
}

/* -------------------------------------------------------------------------- */
/*  Evolution showcase & customisation modal                                  */
/* -------------------------------------------------------------------------- */

export interface MascotEvolutionModalProps {
  visible: boolean;
  streakDays: number;
  style?: MascotStyle;
  upgrade?: MascotUpgradeId;
  onSelectStyle?: (style: MascotStyle) => void;
  onSelectUpgrade?: (upgrade: MascotUpgradeId) => void;
  onClose: () => void;
}

export function MascotEvolutionModal({
  visible,
  streakDays,
  style: mascotStyle = 'majestic',
  upgrade = 'none',
  onSelectStyle,
  onSelectUpgrade,
  onClose,
}: MascotEvolutionModalProps) {
  const safeDays = Math.max(0, Math.floor(Number.isFinite(streakDays) ? streakDays : 0));
  const { current, next, daysToNext, progressPct } = getMascotEvolution(safeDays, mascotStyle);
  const styleMeta = MASCOT_STYLE_META[mascotStyle];
  const equippedUpgrade =
    MASCOT_UPGRADES.find((u) => u.id === upgrade) ?? MASCOT_UPGRADES[0];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <View style={styles.modalSheet}>
          <View style={styles.dragHandle} />

          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalLabel}>KAKI STUDIO · {styleMeta.label.toUpperCase()}</Text>
              <Text style={styles.modalTitle}>Your Singapore Otter</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close mascot evolution showcase"
              hitSlop={10}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && { opacity: 0.7 },
              ]}
            >
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.modalScrollContent}
          >
            {/* 1. Sleek 3-pill style switcher */}
            {onSelectStyle && (
              <View style={styles.styleSwitcherBlock}>
                <View style={styles.stylePillRow}>
                  {MASCOT_STYLE_ORDER.map((id) => {
                    const meta = MASCOT_STYLE_META[id];
                    const active = id === mascotStyle;
                    return (
                      <Pressable
                        key={id}
                        onPress={() => onSelectStyle(id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        style={({ pressed }) => [
                          styles.stylePill,
                          active && styles.stylePillActive,
                          pressed && !active && styles.stylePillPressed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.stylePillLabel,
                            active && styles.stylePillLabelActive,
                          ]}
                        >
                          {meta.label}
                        </Text>
                        <Text
                          style={[
                            styles.stylePillSub,
                            active && styles.stylePillSubActive,
                          ]}
                          numberOfLines={1}
                        >
                          {meta.subtitle}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* 2. Hero current 3D evolution card */}
            <View
              style={[
                styles.heroBox,
                {
                  backgroundColor: STUDIO_CREAM,
                  borderColor: current.accentColor + '3D',
                },
              ]}
            >
              <View style={styles.heroMascotPedestal}>
                <KakiMascot
                  streakDays={safeDays}
                  style={mascotStyle}
                  upgrade={upgrade}
                  mood="proud"
                  size={138}
                />
              </View>

              <View style={styles.heroTitleRow}>
                <Text style={styles.heroStageName}>{current.name}</Text>
                <View style={styles.heroStreakBadge}>
                  <FlameIcon size={13} color={colors.primary} />
                  <Text style={styles.heroStreakText}>
                    {safeDays} {safeDays === 1 ? 'day' : 'days'}
                  </Text>
                </View>
              </View>

              <Text style={styles.heroTagline}>{current.tagline}</Text>

              {equippedUpgrade.id !== 'none' && (
                <View
                  style={[
                    styles.equippedChip,
                    {
                      backgroundColor: equippedUpgrade.badgeBg,
                      borderColor: equippedUpgrade.ringColor + '44',
                    },
                  ]}
                >
                  <Text style={[styles.equippedChipText, { color: colors.ink }]}>
                    Gear: {equippedUpgrade.label}
                  </Text>
                </View>
              )}

              <View style={styles.heroProgressWrap}>
                <View style={styles.heroProgressTrack}>
                  <View
                    style={[
                      styles.heroProgressFill,
                      {
                        width: `${progressPct}%`,
                        backgroundColor: current.accentColor,
                      },
                    ]}
                  />
                </View>
                <Text style={styles.heroProgressLabel}>
                  {next
                    ? `${daysToNext} more ${daysToNext === 1 ? 'day' : 'days'} to unlock ${next.name}`
                    : 'All 5 evolutions unlocked — keep the legend alive'}
                </Text>
              </View>
            </View>

            {/* 3. Optional unlockable cosmetic gear */}
            {onSelectUpgrade && (
              <View style={styles.sectionCard}>
                <View style={styles.sectionCardHeader}>
                  <Text style={styles.sectionCardHeading}>Optional Cosmetic Gear</Text>
                  <Text style={styles.sectionCardMeta}>Frames &amp; auras</Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.upgradesRail}
                >
                  {MASCOT_UPGRADES.map((item) => {
                    const unlocked = safeDays >= item.minDays;
                    const selected = item.id === upgrade;
                    const daysLeft = Math.max(0, item.minDays - safeDays);

                    return (
                      <Pressable
                        key={item.id}
                        disabled={!unlocked}
                        onPress={() => onSelectUpgrade(item.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected, disabled: !unlocked }}
                        style={({ pressed }) => [
                          styles.upgradeChip,
                          selected && {
                            borderColor: item.id === 'none' ? colors.ink : item.ringColor,
                            backgroundColor: item.badgeBg,
                          },
                          !unlocked && styles.upgradeChipLocked,
                          pressed && unlocked && styles.upgradeChipPressed,
                        ]}
                      >
                        <View
                          style={[
                            styles.upgradeIconWrap,
                            {
                              backgroundColor: unlocked ? item.badgeBg : colors.surfaceSubtle,
                              borderColor: unlocked ? item.ringColor + '50' : colors.border,
                            },
                          ]}
                        >
                          {unlocked ? (
                            <UpgradeBadgeIcon upgradeId={item.id} size={18} />
                          ) : (
                            <LockIcon size={13} color={colors.inkMuted} />
                          )}
                        </View>
                        <Text
                          style={[
                            styles.upgradeLabel,
                            !unlocked && styles.upgradeLabelLocked,
                          ]}
                          numberOfLines={1}
                        >
                          {item.shortLabel}
                        </Text>
                        <Text
                          style={[
                            styles.upgradeHint,
                            selected && styles.upgradeHintSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {selected
                            ? 'Equipped'
                            : unlocked
                              ? item.minDays === 0
                                ? 'Default'
                                : 'Unlocked'
                              : `${daysLeft}d left`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* 4. All 5 studio 3D evolution stages for chosen style */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionCardHeading}>
                {styleMeta.label} Evolutions
              </Text>
              <Text style={styles.sectionCardMeta}>5 stages · 30d path</Text>
            </View>

            <View style={styles.stagesList}>
              {MASCOT_STAGES.map((baseStage) => {
                const stage = getStageForStyle(baseStage, mascotStyle);
                const unlocked = safeDays >= stage.minDays;
                const isCurrent = stage.stage === current.stage;
                const daysNeeded = Math.max(0, stage.minDays - safeDays);

                return (
                  <View
                    key={stage.stage}
                    style={[
                      styles.stageRow,
                      isCurrent && {
                        borderColor: stage.accentColor,
                        backgroundColor: stage.badgeBg,
                      },
                      !unlocked && styles.stageRowLocked,
                    ]}
                  >
                    <View
                      style={[
                        styles.stageThumb,
                        {
                          borderColor: unlocked
                            ? isCurrent
                              ? stage.accentColor + '55'
                              : colors.border
                            : colors.border,
                        },
                      ]}
                    >
                      <StudioPortrait
                        style={mascotStyle}
                        stage={stage.stage}
                        size={60}
                        locked={!unlocked}
                      />
                    </View>

                    <View style={styles.stageInfo}>
                      <View style={styles.stageInfoTop}>
                        <Text
                          style={[styles.stageName, !unlocked && styles.stageNameLocked]}
                          numberOfLines={1}
                        >
                          {stage.name}
                        </Text>

                        {isCurrent ? (
                          <View
                            style={[
                              styles.statusPill,
                              { backgroundColor: stage.accentColor },
                            ]}
                          >
                            <Text style={styles.statusPillTextInverse}>Current</Text>
                          </View>
                        ) : unlocked ? (
                          <View style={[styles.statusPill, styles.statusPillUnlocked]}>
                            <CheckIcon size={11} color={colors.protein} strokeWidth={2.6} />
                            <Text style={styles.statusPillTextUnlocked}>Unlocked</Text>
                          </View>
                        ) : (
                          <View style={[styles.statusPill, styles.statusPillLocked]}>
                            <LockIcon size={11} color={colors.inkMuted} />
                            <Text style={styles.statusPillTextLocked}>
                              {daysNeeded}d left
                            </Text>
                          </View>
                        )}
                      </View>

                      <Text style={styles.stageThreshold}>
                        {stage.nextMinDays !== null
                          ? `Stage ${stage.stage} · ${stage.minDays}–${stage.nextMinDays - 1} day streak`
                          : `Stage ${stage.stage} · ${stage.minDays}+ day streak`}
                      </Text>
                      <Text style={styles.stageTagline}>{stage.tagline}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const styles = StyleSheet.create({
  mascotWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  auraPulseRing: {
    position: 'absolute',
    borderWidth: 1.5,
  },
  mascotAnimatedInner: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  mascotSurface: {
    backgroundColor: STUDIO_CREAM,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  portraitFrame: {
    backgroundColor: STUDIO_CREAM,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  portraitImage: {
    backgroundColor: STUDIO_CREAM,
  },
  portraitImageLocked: {
    opacity: 0.24,
  },
  portraitFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  portraitFallbackText: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  lockedVeil: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(252, 250, 247, 0.54)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedIconBubble: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  crownCrest: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moodIndicator: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    borderColor: colors.surface,
  },

  // Banner card
  bannerCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.card,
  },
  bannerCardPressed: {
    backgroundColor: colors.surfaceWarm,
    transform: [{ scale: 0.99 }],
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  bannerAvatarFrame: {
    width: 72,
    height: 72,
    borderRadius: radii.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bannerContent: {
    flex: 1,
    gap: 6,
  },
  bannerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  stageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    flexShrink: 1,
  },
  stageDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stageBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  streakMiniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  streakMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  speechBubble: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderTopLeftRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  speechText: {
    fontSize: 13,
    lineHeight: 17.5,
    fontWeight: '500',
    color: colors.ink,
  },
  progressSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressTrack: {
    flex: 1,
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  progressHint: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },

  // Evolution modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '90%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  dragHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.primary,
    marginBottom: 2,
  },
  modalTitle: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScrollContent: {
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },

  // 3-pill style switcher
  styleSwitcherBlock: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
  },
  stylePillRow: {
    flexDirection: 'row',
    gap: 4,
  },
  stylePill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: radii.md,
    gap: 1,
  },
  stylePillActive: {
    backgroundColor: colors.ink,
    ...shadows.soft,
  },
  stylePillPressed: {
    backgroundColor: colors.surfacePressed,
  },
  stylePillLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  stylePillLabelActive: {
    color: colors.inkInverse,
  },
  stylePillSub: {
    fontSize: 10,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  stylePillSubActive: {
    color: 'rgba(255, 255, 255, 0.72)',
  },

  // Hero card
  heroBox: {
    borderRadius: radii.xl,
    borderWidth: 1,
    alignItems: 'center',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    ...shadows.card,
  },
  heroMascotPedestal: {
    paddingTop: spacing.xs,
    paddingBottom: 2,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  heroStageName: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.35,
    color: colors.ink,
  },
  heroStreakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  heroStreakText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  heroTagline: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  equippedChip: {
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  equippedChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  heroProgressWrap: {
    width: '100%',
    gap: 6,
    marginTop: 4,
  },
  heroProgressTrack: {
    width: '100%',
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  heroProgressFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  heroProgressLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    textAlign: 'center',
    ...tabularNums,
  },

  // Cosmetic gear section
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  sectionCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  sectionCardHeading: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
  },
  sectionCardMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  upgradesRail: {
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  upgradeChip: {
    width: 92,
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1.2,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 6,
    gap: 4,
  },
  upgradeChipLocked: {
    backgroundColor: colors.surfaceSubtle,
    opacity: 0.72,
  },
  upgradeChipPressed: {
    transform: [{ scale: 0.97 }],
  },
  upgradeIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upgradeLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.ink,
  },
  upgradeLabelLocked: {
    color: colors.inkSecondary,
  },
  upgradeHint: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },
  upgradeHintSelected: {
    color: colors.ink,
  },

  // Stage rows
  stagesList: {
    gap: spacing.sm,
  },
  stageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  stageRowLocked: {
    backgroundColor: colors.surfaceSubtle,
  },
  stageThumb: {
    width: 62,
    height: 62,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: STUDIO_CREAM,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    overflow: 'hidden',
  },
  stageInfo: {
    flex: 1,
    gap: 2,
  },
  stageInfoTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  stageName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    flexShrink: 1,
  },
  stageNameLocked: {
    color: colors.inkSecondary,
  },
  stageThreshold: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },
  stageTagline: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.inkSecondary,
    marginTop: 1,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    flexShrink: 0,
  },
  statusPillUnlocked: {
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
  },
  statusPillLocked: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  statusPillTextInverse: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  statusPillTextUnlocked: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.protein,
  },
  statusPillTextLocked: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.inkMuted,
    ...tabularNums,
  },
});
