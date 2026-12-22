import type { TextStyle, ViewStyle } from 'react-native';
import type { FoodSource, MealType } from '../types';

export const colors = {
  // Canvas & Surfaces — sleek, minimal warm alabaster
  background: '#FCFAF7',
  surface: '#FFFFFF',
  surfaceSubtle: '#F6F3EE',
  surfaceWarm: '#FAF5EE',
  surfacePressed: '#EFEAE2',

  // Hairline Borders & Dividers
  border: '#EAE5DC',
  borderStrong: '#DBD4C8',
  divider: '#F0ECE4',

  // Ink / Typography — deep obsidian hierarchy
  ink: '#141311',
  inkSecondary: '#57534E',
  inkMuted: '#8A847C',
  inkInverse: '#FFFFFF',

  // Brand & Restrained Terracotta Accent
  primary: '#E05224',
  primaryDark: '#B83B14',
  primarySoft: '#FEF1EC',
  primaryBorder: '#F6D2C5',

  // Crisp Macro Tones with Whisper-Soft Surfaces
  protein: '#16803C',
  proteinSoft: '#EFF8F2',
  proteinBorder: '#CBE6D4',

  carbs: '#B45309',
  carbsDark: '#92400E',
  carbsSoft: '#FDF6EC',
  carbsBorder: '#F3DFBE',

  fat: '#1D4ED8',
  fatDark: '#1E40AF',
  fatSoft: '#EFF4FE',
  fatBorder: '#CBD9F9',

  // Semantic States
  success: '#16803C',
  successSoft: '#EFF8F2',
  successBorder: '#CBE6D4',

  warning: '#B45309',
  warningSoft: '#FDF6EC',
  warningBorder: '#F3DFBE',

  danger: '#DC2626',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#F9CACA',

  overGoal: '#B83B14',
  overGoalSoft: '#FEF1EC',
  overGoalBorder: '#F6D2C5',

  // Scrims & Photo Overlays
  scrimDark: 'rgba(20, 19, 17, 0.72)',
  scrimMedium: 'rgba(20, 19, 17, 0.44)',
  scrimLight: 'rgba(255, 255, 255, 0.94)',
  scrimGlass: 'rgba(252, 250, 247, 0.88)',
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
    fontSize: 36,
    lineHeight: 40,
    fontWeight: '700',
    letterSpacing: -1.1,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  hero: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '700',
    letterSpacing: -0.7,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  } satisfies TextStyle,
  title1: {
    fontSize: 23,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.45,
    color: colors.ink,
  } satisfies TextStyle,
  title2: {
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '600',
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
    lineHeight: 22,
    fontWeight: '400',
    color: colors.ink,
  } satisfies TextStyle,
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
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
    letterSpacing: 0.85,
    textTransform: 'uppercase',
    color: colors.inkMuted,
  } satisfies TextStyle,
} as const;

// Minimalist hairline elevation — barely-there depth, zero chunky shadows
export const shadows = {
  none: {} satisfies ViewStyle,
  soft: {
    shadowColor: '#141311',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.028,
    shadowRadius: 4,
    elevation: 1,
  } satisfies ViewStyle,
  card: {
    shadowColor: '#141311',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.035,
    shadowRadius: 10,
    elevation: 1,
  } satisfies ViewStyle,
  elevated: {
    shadowColor: '#141311',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.055,
    shadowRadius: 16,
    elevation: 3,
  } satisfies ViewStyle,
  button: {
    shadowColor: '#E05224',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 2,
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
  recipe_estimate: {
    label: 'Recipe estimate',
    description: 'Calculated from typical ingredients',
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
    placeholderBg: '#FBF2E4',
  },
  lunch: {
    label: 'Lunch',
    shortLabel: 'LU',
    bgColor: colors.primarySoft,
    textColor: colors.primaryDark,
    accentColor: colors.primary,
    borderColor: colors.primaryBorder,
    placeholderBg: '#FCEEE8',
  },
  dinner: {
    label: 'Dinner',
    shortLabel: 'DI',
    bgColor: '#F1F3F6',
    textColor: '#334155',
    accentColor: '#475569',
    borderColor: '#DDE2E9',
    placeholderBg: '#ECEFF3',
  },
  snack: {
    label: 'Snack',
    shortLabel: 'SN',
    bgColor: colors.proteinSoft,
    textColor: colors.protein,
    accentColor: colors.protein,
    borderColor: colors.proteinBorder,
    placeholderBg: '#EAF5EE',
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
