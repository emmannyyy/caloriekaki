import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  Ellipse,
  G,
  Line,
  Path,
  Rect,
} from 'react-native-svg';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import { CheckIcon, FlameIcon, XIcon } from './AppIcons';

export type MascotMood = 'happy' | 'cheering' | 'hungry' | 'sleepy' | 'proud';

export interface MascotStage {
  stage: 1 | 2 | 3 | 4 | 5;
  name: string;
  tagline: string;
  minDays: number;
  nextMinDays: number | null;
  accentColor: string;
  badgeBg: string;
}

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

export interface MascotEvolution {
  current: MascotStage;
  next: MascotStage | null;
  daysToNext: number;
  progressPct: number;
}

export function getMascotEvolution(streakDays: number): MascotEvolution {
  const safeDays = Number.isFinite(streakDays)
    ? Math.max(0, Math.floor(streakDays))
    : 0;

  let currentIndex = 0;
  for (let i = 0; i < MASCOT_STAGES.length; i += 1) {
    if (safeDays >= MASCOT_STAGES[i].minDays) {
      currentIndex = i;
    }
  }

  const current = MASCOT_STAGES[currentIndex];
  const next =
    currentIndex < MASCOT_STAGES.length - 1
      ? MASCOT_STAGES[currentIndex + 1]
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
/*  Palette constants for Kaki the Bishan Otter                               */
/* -------------------------------------------------------------------------- */

const FUR = '#8C5E3C';
const FUR_DARK = '#664024';
const FUR_LIGHT = '#A87650';
const CREAM = '#F6ECDC';
const CREAM_SOFT = '#FCF6EC';
const NOSE = '#141311';
const BLUSH = '#F29A7A';
const GOLD = '#EAB308';
const GOLD_DEEP = '#B8860B';
const GOLD_SOFT = '#FEF08A';

/* -------------------------------------------------------------------------- */
/*  SVG sub-layers                                                            */
/* -------------------------------------------------------------------------- */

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

function OtterEyesAndMouth({
  mood,
  stage,
}: {
  mood: MascotMood;
  stage: MascotStage['stage'];
}) {
  const blushOpacity =
    mood === 'cheering' ? 0.62 : mood === 'proud' ? 0.52 : mood === 'hungry' ? 0.36 : 0.44;

  // Baby Kaki gets slightly sleepier/softer cheeks unless explicitly cheering
  const effectiveMood: MascotMood =
    stage === 1 && mood === 'happy' ? 'happy' : mood;

  return (
    <G>
      {/* Rosy cheeks */}
      <Ellipse cx={41} cy={58} rx={5.2} ry={3.2} fill={BLUSH} opacity={blushOpacity} />
      <Ellipse cx={79} cy={58} rx={5.2} ry={3.2} fill={BLUSH} opacity={blushOpacity} />

      {/* Eyes */}
      {effectiveMood === 'cheering' ? (
        <G>
          <Path
            d="M 43 49.5 Q 48 42.5 53 49.5"
            stroke={NOSE}
            strokeWidth={3.1}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 67 49.5 Q 72 42.5 77 49.5"
            stroke={NOSE}
            strokeWidth={3.1}
            strokeLinecap="round"
            fill="none"
          />
        </G>
      ) : effectiveMood === 'sleepy' ? (
        <G>
          <Path
            d="M 43.5 48.5 Q 48 52.2 52.5 48.5"
            stroke={NOSE}
            strokeWidth={2.7}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 67.5 48.5 Q 72 52.2 76.5 48.5"
            stroke={NOSE}
            strokeWidth={2.7}
            strokeLinecap="round"
            fill="none"
          />
          {/* Subtle floating z glyphs (vector, zero emoji) */}
          <Path
            d="M 92 27 H 98 L 92 33 H 98"
            stroke={colors.inkMuted}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity={0.7}
          />
          <Path
            d="M 99 18 H 106 L 99 25 H 106"
            stroke={colors.inkMuted}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            opacity={0.5}
          />
        </G>
      ) : effectiveMood === 'hungry' ? (
        <G>
          {/* Slightly raised hopeful brows */}
          <Path
            d="M 43.5 42.2 Q 48 40 52 41.6"
            stroke={FUR_DARK}
            strokeWidth={1.8}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 76.5 42.2 Q 72 40 68 41.6"
            stroke={FUR_DARK}
            strokeWidth={1.8}
            strokeLinecap="round"
            fill="none"
          />
          <Circle cx={48} cy={48.8} r={4.6} fill={NOSE} />
          <Circle cx={46.6} cy={47.1} r={1.8} fill="#FFFFFF" />
          <Circle cx={49.5} cy={50.2} r={0.85} fill="#FFFFFF" opacity={0.75} />
          <Circle cx={72} cy={48.8} r={4.6} fill={NOSE} />
          <Circle cx={70.6} cy={47.1} r={1.8} fill="#FFFFFF" />
          <Circle cx={73.5} cy={50.2} r={0.85} fill="#FFFFFF" opacity={0.75} />
        </G>
      ) : effectiveMood === 'proud' ? (
        <G>
          <Path
            d="M 43 42.6 Q 48 40.5 53 42.2"
            stroke={FUR_DARK}
            strokeWidth={2}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 67 42.2 Q 72 40.5 77 42.6"
            stroke={FUR_DARK}
            strokeWidth={2}
            strokeLinecap="round"
            fill="none"
          />
          <Circle cx={48} cy={48.4} r={3.9} fill={NOSE} />
          <Circle cx={46.8} cy={46.9} r={1.45} fill="#FFFFFF" />
          <Circle cx={72} cy={48.4} r={3.9} fill={NOSE} />
          <Circle cx={70.8} cy={46.9} r={1.45} fill="#FFFFFF" />
        </G>
      ) : (
        <G>
          {/* Classic happy round glossy eyes */}
          <Circle cx={48} cy={48.5} r={4.1} fill={NOSE} />
          <Circle cx={46.7} cy={46.9} r={1.55} fill="#FFFFFF" />
          <Circle cx={49.5} cy={49.7} r={0.7} fill="#FFFFFF" opacity={0.65} />
          <Circle cx={72} cy={48.5} r={4.1} fill={NOSE} />
          <Circle cx={70.7} cy={46.9} r={1.55} fill="#FFFFFF" />
          <Circle cx={73.5} cy={49.7} r={0.7} fill="#FFFFFF" opacity={0.65} />
        </G>
      )}

      {/* Otter nose (rounded heart-triangle) */}
      <Path
        d="M 55.2 52.2 C 55.2 49.8 64.8 49.8 64.8 52.2 C 64.8 54.4 61.8 56.6 60 56.6 C 58.2 56.6 55.2 54.4 55.2 52.2 Z"
        fill={NOSE}
      />
      <Ellipse cx={58.2} cy={51.8} rx={1.6} ry={0.9} fill="#FFFFFF" opacity={0.35} />

      {/* Mouth per mood */}
      {effectiveMood === 'cheering' ? (
        <G>
          <Path
            d="M 53.5 58.8 Q 60 66.2 66.5 58.8 Z"
            fill="#C94A38"
            stroke={NOSE}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Path
            d="M 56.6 61.8 Q 60 64.8 63.4 61.8"
            fill="#F48A7E"
          />
        </G>
      ) : effectiveMood === 'hungry' ? (
        <G>
          <Path
            d="M 56.5 59.5 Q 60 58 63.5 59.5"
            stroke={NOSE}
            strokeWidth={1.7}
            strokeLinecap="round"
            fill="none"
          />
          <Ellipse cx={60} cy={61.4} rx={2.5} ry={2.1} fill="#C94A38" opacity={0.85} />
          {/* Tiny hungry shimmer drop near cheek */}
          <Path
            d="M 85 52 C 83.2 54.8 83.2 57.5 85 57.5 C 86.8 57.5 86.8 54.8 85 52 Z"
            fill="#60A5FA"
            opacity={0.75}
          />
        </G>
      ) : effectiveMood === 'proud' ? (
        <Path
          d="M 53.5 58.8 Q 60 63.8 67 58"
          stroke={NOSE}
          strokeWidth={2}
          strokeLinecap="round"
          fill="none"
        />
      ) : effectiveMood === 'sleepy' ? (
        <Path
          d="M 56.5 59.8 Q 60 61.8 63.5 59.8"
          stroke={NOSE}
          strokeWidth={1.8}
          strokeLinecap="round"
          fill="none"
        />
      ) : (
        <Path
          d="M 53.5 58.6 Q 56.8 62.6 60 57.2 Q 63.2 62.6 66.5 58.6"
          stroke={NOSE}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      )}

      {/* Subtle otter whiskers */}
      <Line x1={31} y1={54.5} x2={41} y2={55.5} stroke={FUR_DARK} strokeWidth={1.2} strokeLinecap="round" opacity={0.48} />
      <Line x1={30} y1={58.8} x2={40} y2={58.2} stroke={FUR_DARK} strokeWidth={1.2} strokeLinecap="round" opacity={0.42} />
      <Line x1={89} y1={54.5} x2={79} y2={55.5} stroke={FUR_DARK} strokeWidth={1.2} strokeLinecap="round" opacity={0.48} />
      <Line x1={90} y1={58.8} x2={80} y2={58.2} stroke={FUR_DARK} strokeWidth={1.2} strokeLinecap="round" opacity={0.42} />
    </G>
  );
}

function StageBackLayer({ stage }: { stage: MascotStage['stage'] }) {
  if (stage === 4) {
    return (
      <G>
        <Circle cx={60} cy={60} r={53} fill="#FCF7E8" opacity={0.75} />
        <Circle
          cx={60}
          cy={60}
          r={48}
          stroke={GOLD}
          strokeWidth={1.5}
          strokeDasharray="6 5"
          fill="none"
          opacity={0.55}
        />
      </G>
    );
  }
  if (stage === 5) {
    return (
      <G>
        <Circle cx={60} cy={60} r={56} fill="#FEF6CF" opacity={0.72} />
        <Circle cx={60} cy={60} r={47} fill="#FFFBEB" opacity={0.85} />
        <Circle
          cx={60}
          cy={60}
          r={51}
          stroke={GOLD}
          strokeWidth={1.8}
          fill="none"
          opacity={0.62}
        />
        <SparkleStar cx={18} cy={27} r={6} fill={GOLD} opacity={0.92} />
        <SparkleStar cx={103} cy={25} r={5.5} fill={GOLD} opacity={0.92} />
        <SparkleStar cx={15} cy={78} r={4} fill={colors.primary} opacity={0.72} />
        <SparkleStar cx={106} cy={74} r={4.5} fill={GOLD_DEEP} opacity={0.78} />
      </G>
    );
  }
  return null;
}

function StageAccessories({ stage }: { stage: MascotStage['stage'] }) {
  switch (stage) {
    case 1:
      // Baby Kaki: tiny terracotta headband with side knot bow
      return (
        <G>
          <Path
            d="M 35 37 Q 60 28 85 37"
            stroke={colors.primary}
            strokeWidth={6}
            strokeLinecap="round"
            fill="none"
          />
          <Circle cx={60} cy={32.5} r={2.2} fill="#FEF1EC" opacity={0.9} />
          {/* Tiny headband bow */}
          <Path d="M 80 34 C 83 28 89 30 85 36 Z" fill={colors.primaryDark} />
          <Path d="M 84 35 C 90 32 91 39 84 38 Z" fill={colors.primary} />
          {/* Cute tucked baby paws */}
          <Ellipse cx={48} cy={83} rx={6.5} ry={4.6} fill={FUR_DARK} />
          <Ellipse cx={72} cy={83} rx={6.5} ry={4.6} fill={FUR_DARK} />
          <Ellipse cx={48} cy={82.4} rx={3.8} ry={2.4} fill={FUR_LIGHT} opacity={0.45} />
          <Ellipse cx={72} cy={82.4} rx={3.8} ry={2.4} fill={FUR_LIGHT} opacity={0.45} />
        </G>
      );

    case 2:
      // Kopitiam Kaki: sporty sweatband + classic SG kopitiam kopi cup with steam
      return (
        <G>
          {/* Sporty sweatband */}
          <Path
            d="M 34 38 Q 60 29 86 38"
            stroke={colors.primary}
            strokeWidth={7.5}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 36 38 Q 60 30.2 84 38"
            stroke="#FFF7ED"
            strokeWidth={2}
            strokeLinecap="round"
            fill="none"
          />

          {/* Left resting paw */}
          <Ellipse cx={42} cy={82} rx={6.4} ry={5} fill={FUR} stroke={FUR_DARK} strokeWidth={1.6} />

          {/* Traditional Kopitiam Cup held on right */}
          <G transform="translate(73, 69)">
            {/* Subtle steam curls */}
            <Path
              d="M 10 -2 Q 8 -6 11 -9"
              stroke={colors.inkMuted}
              strokeWidth={1.4}
              strokeLinecap="round"
              fill="none"
              opacity={0.55}
            />
            <Path
              d="M 15 -1 Q 17 -5 14 -8"
              stroke={colors.inkMuted}
              strokeWidth={1.3}
              strokeLinecap="round"
              fill="none"
              opacity={0.45}
            />
            {/* Handle */}
            <Path
              d="M 19 6 C 24 6 24 14 19 14"
              stroke="#D9D1C5"
              strokeWidth={2.5}
              fill="none"
            />
            {/* Ceramic cup body */}
            <Path
              d="M 4 2 H 20 L 18 17 C 17.7 19.2 15.8 20.5 12 20.5 C 8.2 20.5 6.3 19.2 6 17 Z"
              fill="#FFFFFF"
              stroke={FUR_DARK}
              strokeWidth={1.5}
            />
            {/* Classic green kopitiam stripe */}
            <Path d="M 5.4 7 H 18.6" stroke={colors.protein} strokeWidth={2.2} />
            <Path d="M 5.9 10.2 H 18.1" stroke={colors.protein} strokeWidth={0.9} opacity={0.65} />
            {/* Dark kopi-o surface */}
            <Ellipse cx={12} cy={3} rx={7} ry={1.8} fill="#4B2810" />
            {/* Saucer */}
            <Ellipse cx={12} cy={21} rx={11} ry={2.8} fill="#FFFFFF" stroke={FUR_DARK} strokeWidth={1.4} />
            <Ellipse cx={12} cy={20.6} rx={7.5} ry={1.2} fill={colors.protein} opacity={0.35} />
          </G>

          {/* Right paw holding cup */}
          <Ellipse cx={75} cy={83} rx={5.8} ry={4.6} fill={FUR} stroke={FUR_DARK} strokeWidth={1.5} />
        </G>
      );

    case 3:
      // Hawker Hustler: crisp pandan visor + scarf + tiny dumbbells flexed
      return (
        <G>
          {/* Running visor band */}
          <Path
            d="M 33 37 Q 60 27.5 87 37"
            stroke={colors.protein}
            strokeWidth={6.8}
            strokeLinecap="round"
            fill="none"
          />
          {/* Visor brim */}
          <Path
            d="M 36 37 Q 60 31.5 84 37 Q 60 40.5 36 37 Z"
            fill="#0F5F2B"
          />
          <Circle cx={60} cy={33.5} r={1.8} fill={colors.proteinSoft} />

          {/* Flowing pandan scarf */}
          <Path
            d="M 39 70 Q 60 77 81 70 L 79 77 Q 60 83 41 77 Z"
            fill={colors.protein}
            stroke="#0F5F2B"
            strokeWidth={1.2}
          />
          <Path
            d="M 71 75 L 82 91 L 73 94 L 66 77 Z"
            fill={colors.protein}
            stroke="#0F5F2B"
            strokeWidth={1.2}
            strokeLinejoin="round"
          />

          {/* Flexing arms with mini dumbbells */}
          <Path d="M 38 77 Q 22 72 24 58" stroke={FUR} strokeWidth={8.5} strokeLinecap="round" fill="none" />
          <Path d="M 82 77 Q 98 72 96 58" stroke={FUR} strokeWidth={8.5} strokeLinecap="round" fill="none" />
          {/* Left mini dumbbell */}
          <G transform="translate(15, 50) rotate(-18, 9, 8)">
            <Rect x={3} y={6.5} width={12} height={3} rx={1.5} fill={NOSE} />
            <Rect x={0} y={2} width={4.8} height={12} rx={2} fill={colors.primary} />
            <Rect x={13.2} y={2} width={4.8} height={12} rx={2} fill={colors.primary} />
          </G>
          {/* Right mini dumbbell */}
          <G transform="translate(87, 50) rotate(18, 9, 8)">
            <Rect x={3} y={6.5} width={12} height={3} rx={1.5} fill={NOSE} />
            <Rect x={0} y={2} width={4.8} height={12} rx={2} fill={colors.primary} />
            <Rect x={13.2} y={2} width={4.8} height={12} rx={2} fill={colors.primary} />
          </G>
          <Circle cx={24} cy={58} r={4.8} fill={FUR} stroke={FUR_DARK} strokeWidth={1.3} />
          <Circle cx={96} cy={58} r={4.8} fill={FUR} stroke={FUR_DARK} strokeWidth={1.3} />
        </G>
      );

    case 4:
      // Hybrid Athlete: sleek obsidian-gold headband + HYROX/IPPT finisher medal
      return (
        <G>
          {/* Sleek athletic headband */}
          <Path
            d="M 34 36.5 Q 60 27.5 86 36.5"
            stroke={NOSE}
            strokeWidth={6.5}
            strokeLinecap="round"
            fill="none"
          />
          <Path
            d="M 37 36.5 Q 60 29 83 36.5"
            stroke={GOLD}
            strokeWidth={1.8}
            strokeLinecap="round"
            fill="none"
          />
          {/* Medal lanyard V-ribbon */}
          <Path
            d="M 45 70 L 60 88 L 75 70"
            stroke={colors.primary}
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d="M 46.5 70 L 60 86.5 L 73.5 70"
            stroke={GOLD}
            strokeWidth={1}
            fill="none"
            opacity={0.7}
          />
          {/* Shining gold finisher medal */}
          <Circle cx={60} cy={92.5} r={8.5} fill={GOLD} stroke={GOLD_DEEP} strokeWidth={1.8} />
          <Circle cx={60} cy={92.5} r={5.8} fill="#FDE047" opacity={0.85} />
          <SparkleStar cx={60} cy={92.5} r={4.2} fill={GOLD_DEEP} />
          {/* Confident paws at hips */}
          <Ellipse cx={39} cy={83} rx={6} ry={4.6} fill={FUR_DARK} />
          <Ellipse cx={81} cy={83} rx={6} ry={4.6} fill={FUR_DARK} />
        </G>
      );

    case 5:
      // Golden Legend: sculpted golden crown + royal scarf + chest crest
      return (
        <G>
          {/* Golden Crown perched between ears */}
          <G transform="translate(0, 1)">
            <Path
              d="M 40 31 L 42 15 L 52 24 L 60 11 L 68 24 L 78 15 L 80 31 Z"
              fill={GOLD}
              stroke={GOLD_DEEP}
              strokeWidth={1.8}
              strokeLinejoin="round"
            />
            <Rect x={40} y={28} width={40} height={6} rx={3} fill={GOLD_DEEP} />
            <Rect x={42} y={29.2} width={36} height={2.5} rx={1.25} fill={GOLD_SOFT} opacity={0.75} />
            {/* Crown jewels */}
            <Circle cx={60} cy={22} r={3.1} fill={colors.primary} stroke="#FFF7ED" strokeWidth={0.9} />
            <Circle cx={42} cy={14.5} r={2} fill={GOLD_SOFT} stroke={GOLD_DEEP} strokeWidth={0.8} />
            <Circle cx={60} cy={10.5} r={2.3} fill={GOLD_SOFT} stroke={GOLD_DEEP} strokeWidth={0.8} />
            <Circle cx={78} cy={14.5} r={2} fill={GOLD_SOFT} stroke={GOLD_DEEP} strokeWidth={0.8} />
          </G>

          {/* Royal terracotta & gold trim cape collar */}
          <Path
            d="M 38 70 Q 60 79 82 70 L 84 78 Q 60 86 36 78 Z"
            fill={colors.primary}
            stroke={GOLD_DEEP}
            strokeWidth={1.3}
          />
          <Path
            d="M 38.5 76.5 Q 60 84.5 81.5 76.5"
            stroke={GOLD}
            strokeWidth={1.8}
            fill="none"
          />
          {/* Golden clasp emblem */}
          <Circle cx={60} cy={78.5} r={4.8} fill={GOLD} stroke={GOLD_DEEP} strokeWidth={1.4} />
          <SparkleStar cx={60} cy={78.5} r={2.9} fill="#FFFBEB" />

          {/* Proud raised paws */}
          <Ellipse cx={38} cy={83} rx={6.4} ry={4.8} fill={FUR} stroke={FUR_DARK} strokeWidth={1.5} />
          <Ellipse cx={82} cy={83} rx={6.4} ry={4.8} fill={FUR} stroke={FUR_DARK} strokeWidth={1.5} />
        </G>
      );

    default:
      return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  Static SVG artwork component                                              */
/* -------------------------------------------------------------------------- */

function KakiArtwork({
  stage,
  mood,
  size,
}: {
  stage: MascotStage['stage'];
  mood: MascotMood;
  size: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" fill="none">
      {/* Stage aura / halo / legend sparkles */}
      <StageBackLayer stage={stage} />

      {/* Ground contact shadow */}
      <Ellipse cx={60} cy={109} rx={27} ry={4.8} fill={colors.ink} opacity={0.08} />

      {/* Iconic curled otter tail */}
      <Path
        d="M 76 92 C 92 94 105 88 103 78 C 101 73 95 75 94 80 C 92 86 84 85 78 84 Z"
        fill={FUR_DARK}
      />

      {/* Little round feet */}
      <Ellipse cx={46} cy={104.5} rx={8.5} ry={4.8} fill={FUR_DARK} />
      <Ellipse cx={74} cy={104.5} rx={8.5} ry={4.8} fill={FUR_DARK} />

      {/* Pear-shaped otter torso */}
      <Ellipse
        cx={60}
        cy={85}
        rx={23.5}
        ry={21.5}
        fill={FUR}
        stroke={FUR_DARK}
        strokeWidth={1.8}
      />
      {/* Warm cream belly patch */}
      <Ellipse cx={60} cy={87.5} rx={14.5} ry={15} fill={CREAM} />

      {/* Rounded smooth otter ears (placed behind head) */}
      <Circle cx={34.5} cy={38.5} r={8.2} fill={FUR} stroke={FUR_DARK} strokeWidth={1.8} />
      <Circle cx={34.5} cy={38.5} r={4.2} fill={CREAM} opacity={0.8} />
      <Circle cx={85.5} cy={38.5} r={8.2} fill={FUR} stroke={FUR_DARK} strokeWidth={1.8} />
      <Circle cx={85.5} cy={38.5} r={4.2} fill={CREAM} opacity={0.8} />

      {/* Iconic rounded wide otter head */}
      <Ellipse
        cx={60}
        cy={50.5}
        rx={28.5}
        ry={23.5}
        fill={FUR}
        stroke={FUR_DARK}
        strokeWidth={1.8}
      />

      {/* Soft forehead fur sheen */}
      <Ellipse cx={53} cy={36} rx={11} ry={4.8} fill={FUR_LIGHT} opacity={0.35} />

      {/* Iconic cream muzzle & lower cheek mask */}
      <Path
        d="M 35 55 C 35 45 47 41 60 41 C 73 41 85 45 85 55 C 85 66.5 73.5 71 60 71 C 46.5 71 35 66.5 35 55 Z"
        fill={CREAM}
      />
      {/* Highlight under muzzle */}
      <Ellipse cx={60} cy={60.5} rx={13} ry={8.2} fill={CREAM_SOFT} opacity={0.8} />

      {/* Expressive face */}
      <OtterEyesAndMouth mood={mood} stage={stage} />

      {/* Evolution-specific headwear, props & medals */}
      <StageAccessories stage={stage} />
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Public animated <KakiMascot />                                            */
/* -------------------------------------------------------------------------- */

export interface KakiMascotProps {
  streakDays: number;
  mood?: MascotMood;
  size?: number;
  animated?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function KakiMascot({
  streakDays,
  mood = 'happy',
  size = 80,
  animated = true,
  style,
}: KakiMascotProps) {
  const { current } = getMascotEvolution(streakDays);
  const floatAnim = useRef(new Animated.Value(0)).current;
  const glowAnim = useRef(new Animated.Value(0.65)).current;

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
          duration: mood === 'cheering' ? 880 : 1250,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: mood === 'cheering' ? 880 : 1250,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    bobLoop.start();

    let pulseLoop: Animated.CompositeAnimation | null = null;
    if (current.stage >= 4) {
      pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(glowAnim, {
            toValue: 1,
            duration: 1100,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(glowAnim, {
            toValue: 0.48,
            duration: 1100,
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
  }, [animated, current.stage, floatAnim, glowAnim, mood]);

  const peakLift = mood === 'cheering' ? -4 : -3;
  const translateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, peakLift],
  });
  const scaleY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.022],
  });
  const scaleX = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.988],
  });

  return (
    <View style={[styles.mascotWrap, { width: size, height: size }, style]}>
      {current.stage >= 4 && animated && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.auraPulseRing,
            {
              width: size * 0.92,
              height: size * 0.92,
              borderRadius: (size * 0.92) / 2,
              borderColor: current.stage === 5 ? GOLD : GOLD_DEEP,
              opacity: glowAnim,
            },
          ]}
        />
      )}
      <Animated.View
        style={{
          transform: [{ translateY }, { scaleX }, { scaleY }],
        }}
      >
        <KakiArtwork stage={current.stage} mood={mood} size={size} />
      </Animated.View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*  Companion banner card for TodayScreen                                     */
/* -------------------------------------------------------------------------- */

export interface MascotBannerCardProps {
  streakDays: number;
  mood?: MascotMood;
  speechLine: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function MascotBannerCard({
  streakDays,
  mood = 'happy',
  speechLine,
  onPress,
  style,
}: MascotBannerCardProps) {
  const safeDays = Math.max(0, Math.floor(Number.isFinite(streakDays) ? streakDays : 0));
  const { current, next, daysToNext, progressPct } = getMascotEvolution(safeDays);

  const content = (
    <View style={styles.bannerRow}>
      <View
        style={[
          styles.bannerAvatarFrame,
          {
            backgroundColor: current.badgeBg,
            borderColor: current.accentColor + '38',
          },
        ]}
      >
        <KakiMascot streakDays={safeDays} mood={mood} size={62} />
      </View>

      <View style={styles.bannerContent}>
        <View style={styles.bannerMetaRow}>
          <View style={[styles.stageBadge, { backgroundColor: current.badgeBg }]}>
            <View
              style={[styles.stageDot, { backgroundColor: current.accentColor }]}
            />
            <Text style={[styles.stageBadgeText, { color: current.accentColor }]}>
              Stage {current.stage} · {current.name}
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
        accessibilityLabel={`${current.name}, ${safeDays} day streak. Tap to view evolutions.`}
        style={({ pressed }) => [
          styles.bannerCard,
          pressed && styles.bannerCardPressed,
          style,
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return <View style={[styles.bannerCard, style]}>{content}</View>;
}

/* -------------------------------------------------------------------------- */
/*  Evolution showcase modal                                                  */
/* -------------------------------------------------------------------------- */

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

export interface MascotEvolutionModalProps {
  visible: boolean;
  streakDays: number;
  onClose: () => void;
}

export function MascotEvolutionModal({
  visible,
  streakDays,
  onClose,
}: MascotEvolutionModalProps) {
  const safeDays = Math.max(0, Math.floor(Number.isFinite(streakDays) ? streakDays : 0));
  const { current, next, daysToNext, progressPct } = getMascotEvolution(safeDays);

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
              <Text style={styles.modalLabel}>KAKI EVOLUTION</Text>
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
            {/* Hero current evolution card */}
            <View
              style={[
                styles.heroBox,
                {
                  backgroundColor: current.badgeBg,
                  borderColor: current.accentColor + '40',
                },
              ]}
            >
              <KakiMascot streakDays={safeDays} mood="proud" size={126} />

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

            {/* Plain-English explainer */}
            <View style={styles.explainerCard}>
              <Text style={styles.explainerHeading}>How Kaki grows</Text>
              <Text style={styles.explainerBody}>
                Log at least one meal or workout each day to keep your streak going. As your
                streak hits 3, 7, 14, and 30 days, Kaki picks up new Singapore gear and levels up.
              </Text>
            </View>

            {/* All 5 evolution stages */}
            <View style={styles.stagesList}>
              {MASCOT_STAGES.map((stage) => {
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
                        { backgroundColor: unlocked ? stage.badgeBg : colors.surfaceSubtle },
                        !unlocked && { opacity: 0.42 },
                      ]}
                    >
                      <KakiArtwork
                        stage={stage.stage}
                        mood={unlocked ? 'happy' : 'sleepy'}
                        size={54}
                      />
                    </View>

                    <View style={styles.stageInfo}>
                      <View style={styles.stageInfoTop}>
                        <Text style={[styles.stageName, !unlocked && styles.stageNameLocked]}>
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
                          ? `${stage.minDays}–${stage.nextMinDays - 1} day streak`
                          : `${stage.minDays}+ day streak`}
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
    maxHeight: '88%',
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
    paddingBottom: spacing.lg,
  },
  heroBox: {
    borderRadius: radii.xl,
    borderWidth: 1,
    alignItems: 'center',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  heroProgressWrap: {
    width: '100%',
    gap: 6,
    marginTop: 4,
  },
  heroProgressTrack: {
    width: '100%',
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.75)',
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
  explainerCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  explainerHeading: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
  },
  explainerBody: {
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.inkSecondary,
  },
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
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
