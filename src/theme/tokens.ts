import type { TextStyle, ViewStyle } from 'react-native';
import type { FoodSource, MealType } from '../types';

export const colors = {
  // Canvas & Surfaces — light-first warm kopitiam canvas
  background: '#FAF8F5',
  surface: '#FFFFFF',
  surfaceSubtle: '#F4EFE8',
  surfaceWarm: '#FDF6EE',
  surfacePressed: '#F1ECE4',

  // Hairline Borders & Dividers
  border: '#ECE7DF',
  borderStrong: '#DDD5C9',
  divider: '#F1ECE4',

  // Ink / Typography
  ink: '#1C1917',
  inkSecondary: '#57534E',
  inkMuted: '#8A8279',
  inkInverse: '#FFFFFF',

  // Brand & Singapore-inspired Accents
  primary: '#E85D2A', // Chilli-terracotta
  primaryDark: '#C94617',
  primarySoft: '#FCECE5',
  primaryBorder: '#F6CFC0',

  protein: '#15803D', // Pandan green
  proteinSoft: '#E7F5EC',
  proteinBorder: '#C1E4CD',

  carbs: '#D97706', // Kaya amber
  carbsDark: '#B45309',
  carbsSoft: '#FEF3E1',
  carbsBorder: '#F8DCA8',

  fat: '#2563EB', // Water / fat blue
  fatDark: '#1D4ED8',
  fatSoft: '#EAF1FE',
  fatBorder: '#C5D9FA',

  // Semantic States
  success: '#15803D',
  successSoft: '#E7F5EC',
  successBorder: '#C1E4CD',

  warning: '#B45309',
  warningSoft: '#FEF3E1',
  warningBorder: '#F8DCA8',

  danger: '#DC2626',
  dangerSoft: '#FEECEC',
  dangerBorder: '#F8C4C4',

  overGoal: '#C2410C',
  overGoalSoft: '#FDEEE6',
  overGoalBorder: '#F4C6AE',

  // Scrims & Photo Overlays
  scrimDark: 'rgba(28, 25, 23, 0.72)',
  scrimMedium: 'rgba(28, 25, 23, 0.45)',
  scrimLight: 'rgba(255, 255, 255, 0.92)',
  scrimGlass: 'rgba(250, 248, 245, 0.86)',
} as const;

export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 22,
  xxl: 26,
  pill: 999,
} as const;

export const tabularNums: TextStyle = {
  fontVariant: ['tabular-nums'],
};

export const typography = {
  display: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '700',
    letterSpacing: -0.9,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  hero: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  title1: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
  } satisfies TextStyle,
  title2: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  } satisfies TextStyle,
  headline: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.ink,
  } satisfies TextStyle,
  body: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '400',
    color: colors.ink,
  } satisfies TextStyle,
  bodyMedium: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    color: colors.ink,
  } satisfies TextStyle,
  callout: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    letterSpacing: -0.1,
    color: colors.ink,
  } satisfies TextStyle,
  subhead: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: colors.inkSecondary,
  } satisfies TextStyle,
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.inkMuted,
  } satisfies TextStyle,
  micro: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.15,
    color: colors.inkSecondary,
  } satisfies TextStyle,
  label: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: colors.inkMuted,
  } satisfies TextStyle,
} as const;

export const shadows = {
  none: {} satisfies ViewStyle,
  soft: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  } satisfies ViewStyle,
  card: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.045,
    shadowRadius: 12,
    elevation: 2,
  } satisfies ViewStyle,
  elevated: {
    shadowColor: '#1C1917',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 5,
  } satisfies ViewStyle,
  button: {
    shadowColor: '#E85D2A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 10,
    elevation: 3,
  } satisfies ViewStyle,
} as const;

export interface SourceBadgeMeta {
  label: string;
  description: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
  dotColor: string;
}

export const sourceBadgeMeta: Record<FoodSource, SourceBadgeMeta> = {
  hpb_sg_foodid: {
    label: 'HPB SG',
    description: 'Health Promotion Board Singapore database',
    bgColor: colors.proteinSoft,
    textColor: colors.protein,
    borderColor: colors.proteinBorder,
    dotColor: colors.protein,
  },
  sg_chain: {
    label: 'SG Chain',
    description: 'Official Singapore chain nutrition guide',
    bgColor: colors.primarySoft,
    textColor: colors.primaryDark,
    borderColor: colors.primaryBorder,
    dotColor: colors.primary,
  },
  open_food_facts: {
    label: 'Barcode',
    description: 'Open Food Facts verified barcode',
    bgColor: colors.fatSoft,
    textColor: colors.fatDark,
    borderColor: colors.fatBorder,
    dotColor: colors.fat,
  },
  ai_estimate: {
    label: 'AI Est.',
    description: 'AI vision or text estimate',
    bgColor: colors.carbsSoft,
    textColor: colors.carbsDark,
    borderColor: colors.carbsBorder,
    dotColor: colors.carbs,
  },
  user_custom: {
    label: 'Custom',
    description: 'User-entered nutrition',
    bgColor: colors.surfaceSubtle,
    textColor: colors.inkSecondary,
    borderColor: colors.borderStrong,
    dotColor: colors.inkMuted,
  },
};

export interface MealTypeMeta {
  label: string;
  shortLabel: string;
  bgColor: string;
  textColor: string;
  accentColor: string;
  borderColor: string;
  placeholderBg: string;
}

export const mealTypeMeta: Record<MealType, MealTypeMeta> = {
  breakfast: {
    label: 'Breakfast',
    shortLabel: 'BF',
    bgColor: colors.carbsSoft,
    textColor: colors.carbsDark,
    accentColor: colors.carbs,
    borderColor: colors.carbsBorder,
    placeholderBg: '#FCEFD8',
  },
  lunch: {
    label: 'Lunch',
    shortLabel: 'LU',
    bgColor: colors.primarySoft,
    textColor: colors.primaryDark,
    accentColor: colors.primary,
    borderColor: colors.primaryBorder,
    placeholderBg: '#F9E6DD',
  },
  dinner: {
    label: 'Dinner',
    shortLabel: 'DI',
    bgColor: '#EEF2F7',
    textColor: '#334155',
    accentColor: '#475569',
    borderColor: '#D6DFEB',
    placeholderBg: '#E9EEF5',
  },
  snack: {
    label: 'Snack',
    shortLabel: 'SN',
    bgColor: colors.proteinSoft,
    textColor: colors.protein,
    accentColor: colors.protein,
    borderColor: colors.proteinBorder,
    placeholderBg: '#E4F3E9',
  },
};

export interface ConfidenceTone {
  label: 'high' | 'medium' | 'low';
  textColor: string;
  bgColor: string;
  borderColor: string;
  dotColor: string;
}

export function getConfidenceTone(uncertaintyPct: number): ConfidenceTone {
  if (uncertaintyPct <= 6) {
    return {
      label: 'high',
      textColor: colors.protein,
      bgColor: colors.proteinSoft,
      borderColor: colors.proteinBorder,
      dotColor: colors.protein,
    };
  }
  if (uncertaintyPct <= 10) {
    return {
      label: 'medium',
      textColor: colors.carbsDark,
      bgColor: colors.carbsSoft,
      borderColor: colors.carbsBorder,
      dotColor: colors.carbs,
    };
  }
  return {
    label: 'low',
    textColor: colors.inkSecondary,
    bgColor: colors.surfaceSubtle,
    borderColor: colors.borderStrong,
    dotColor: colors.inkMuted,
  };
}

export const theme = {
  colors,
  spacing,
  radii,
  typography,
  shadows,
  tabularNums,
  sourceBadgeMeta,
  mealTypeMeta,
  getConfidenceTone,
} as const;

export type Theme = typeof theme;
