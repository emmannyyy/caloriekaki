import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { MealDraft, MealItem, MealType } from '../types';
import { colors, mealTypeMeta, radii, spacing, tabularNums } from '../theme/tokens';
import { commonShare, formatShare, shareOf } from '../services/sharing';
import {
  formatNumber, itemUnit,
  isExactMeal,
  parseLocaleNumber,
  roundDisplay,
  type NutritionValues,
} from '../services/portionMath';
import { EditItemNutritionSheet } from './EditItemNutritionSheet';
import { MealPhoto } from './MealPhoto';
import { ShareSheet } from './ShareSheet';
import { LeftoversSheet } from './LeftoversSheet';
import { canHaveLeftovers, type Leftovers } from '../ai/leftovers';
import { CameraIcon, CheckIcon, MinusIcon, PencilIcon, PlusIcon, SearchIcon, SendIcon, TrashIcon } from './AppIcons';

const SHARES = [
  { value: 1, label: 'All of it', short: 'All', spoken: 'all of it' },
  { value: 0.5, label: 'Half', short: 'Half', spoken: 'half' },
  { value: 1 / 3, label: '⅓', short: '⅓', spoken: 'a third' },
];
const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export interface ReviewTweak {
  id: string;
  label: string;
  active: boolean;
}

export interface MealReviewProps {
  draft: Pick<
    MealDraft,
    'title' | 'mealType' | 'items' | 'totalCalories' | 'totalProteinG' | 'totalCarbsG' | 'totalFatG' | 'uncertaintyPct'
  > & { reasoning?: string };
  photoUris: string[];
  tweaks?: ReviewTweak[];
  canAddPhoto?: boolean;
  /** Shown when the estimate can be redone from the original photo or text. */
  canCorrect?: boolean;
  onTitle: (title: string) => void;
  onMealType: (type: MealType) => void;
  /** `from` is the dish before typing began. Scale from it, so half-typed numbers leave no rounding behind. */
  onGrams: (itemId: string, grams: number, from?: MealItem) => void;
  onScale: (itemId: string, factor: number) => void;
  /** Saves exact user-entered calories and macros for a dish. */
  onExactItem?: (itemId: string, values: NutritionValues) => void;
  onSwap?: (itemId: string, name: string) => void;
  onRemove: (itemId: string) => void;
  onTweak?: (id: string) => void;
  onAddPhoto?: () => void;
  onAddSearch?: () => void;
  addSearchLabel?: string;
  onCorrect?: (words: string) => void;
  /** Sets how much of each dish this person ate, by item id. */
  onShares?: (shares: Record<string, number>) => void;
  /** Takes what was left on the plate off each dish, by item id. */
  onLeftovers?: (left: Leftovers) => void;
  isTweak: (item: MealItem) => boolean;
  /** Explains how far to trust the estimate. */
  onInfo?: () => void;
  /** What the meal cost in S$, as typed. Shown only when tracking spending. */
  cost?: { value: string; onChange: (value: string) => void };
}

/** Rounded so the range reads as an estimate, not a measurement. */
export function estimateRange(calories: number, uncertaintyPct: number): [number, number] | null {
  if (uncertaintyPct < 10 || calories < 40) return null;
  const round = (value: number) => Math.round(value / 10) * 10;
  const spread = (calories * uncertaintyPct) / 100;
  return [Math.max(0, round(calories - spread)), round(calories + spread)];
}

function gramStep(grams: number): number {
  return grams < 60 ? 5 : grams < 200 ? 10 : 25;
}

function ItemRow({
  item,
  removable,
  onGrams,
  onScale,
  onEditNutrition,
  onSwap,
  onShare,
  onRemove,
}: {
  item: MealItem;
  removable: boolean;
  onGrams: (grams: number, from?: MealItem) => void;
  onScale: (factor: number) => void;
  onEditNutrition?: () => void;
  onSwap?: (name: string) => void;
  /** Left out when there's one dish, as the choice for the whole meal already covers it. */
  onShare?: (share: number) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState(formatNumber(item.grams));
  const [editing, setEditing] = useState(false);
  // Applied while typing: tapping Log doesn't close the keyboard first, so waiting for that saved the old amount.
  const from = useRef(item);
  const sent = useRef(item.grams);
  useEffect(() => {
    // While typing, only follow a change made elsewhere, such as tapping Half.
    if (!editing || Math.abs(item.grams - sent.current) >= 1) {
      from.current = item;
      sent.current = item.grams;
      setText(formatNumber(item.grams));
    }
  }, [editing, item]);

  const adjustable = shareOf(item) > 0 && item.calories >= 0 && !item.matchedFoodId?.startsWith('sg-mod-');
  const weighed = item.grams > 0;
  const unit = itemUnit(item);
  const step = gramStep(item.grams);
  const nudge = (direction: 1 | -1) =>
    weighed ? onGrams(Math.max(1, Math.round((Math.round(item.grams / step) * step + direction * step) * 100) / 100)) : onScale(direction > 0 ? 1.25 : 0.8);
  const type = (value: string) => {
    const next = value.replace(/[^0-9.,]/g, '');
    setText(next);
    const typed = parseLocaleNumber(next);
    const grams = typed !== null && typed > 0 ? Math.min(5000, typed) : from.current.grams;
    sent.current = grams;
    onGrams(grams, from.current);
  };
  const displayKcal = roundDisplay(item.calories);

  return (
    <View style={styles.item}>
      <View style={styles.itemTop}>
        <Text style={styles.itemName}>{item.name}</Text>
        {onEditNutrition && !item.matchedFoodId?.startsWith('sg-mod-') ? (
          <Pressable
            onPress={onEditNutrition}
            hitSlop={8}
            style={({ pressed }) => [styles.itemKcalBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${item.name}, ${displayKcal} kilocalories. Tap to edit exact calories and macros.`}
          >
            <Text maxFontSizeMultiplier={1.4} style={styles.itemKcal}>
              {displayKcal.toLocaleString('en-SG')}
              <Text style={styles.unit}> kcal</Text>
            </Text>
            <PencilIcon size={12} color={colors.primaryDark} strokeWidth={2.2} />
          </Pressable>
        ) : (
          <Text maxFontSizeMultiplier={1.5} style={styles.itemKcal}>
            {displayKcal.toLocaleString('en-SG')}
            <Text style={styles.unit}> kcal</Text>
          </Text>
        )}
        {removable ? (
          <Pressable onPress={onRemove} hitSlop={12} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`}>
            <TrashIcon size={16} color={colors.inkMuted} />
          </Pressable>
        ) : null}
      </View>

      <View style={styles.itemBottom}>
        <Text style={styles.itemSub} numberOfLines={2}>
          {item.manualOverride ? 'By hand · ' : ''}
          {item.whole
            ? shareOf(item) === 0
              ? 'Didn’t have any'
              : `${formatShare(shareOf(item))} of ${formatNumber(item.whole.grams)}${unit}`
            : item.portionLabel}{' '}
          · {formatNumber(item.proteinG, 1)}g protein
        </Text>
        {adjustable ? (
        <View style={styles.stepper}>
          <Pressable onPress={() => nudge(-1)} style={styles.stepBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Less ${item.name}`}>
            <MinusIcon size={16} color={colors.ink} />
          </Pressable>
          {weighed ? (
            <TextInput
              value={editing ? `${text}` : `${formatNumber(item.grams)}${unit}`}
              onFocus={() => {
                from.current = item;
                sent.current = item.grams;
                setEditing(true);
              }}
              onChangeText={type}
              onBlur={() => setEditing(false)}
              keyboardType="decimal-pad"
              returnKeyType="done"
              selectTextOnFocus
              maxLength={7}
              style={styles.grams}
              accessibilityLabel={`${item.name} amount in ${unit === 'ml' ? 'millilitres' : 'grams'}`}
            />
          ) : (
            <Text maxFontSizeMultiplier={1.3} style={styles.grams}>Portion</Text>
          )}
          <Pressable onPress={() => nudge(1)} style={styles.stepBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`More ${item.name}`}>
            <PlusIcon size={16} color={colors.ink} />
          </Pressable>
        </View>
        ) : null}
      </View>

      {onShare ? (
        <View style={styles.dishShares}>
          {SHARES.map((option) => {
            const active = Math.abs(shareOf(item) - option.value) < 0.005;
            return (
              <Pressable
                key={option.label}
                onPress={() => onShare(option.value)}
                hitSlop={{ top: 6, bottom: 6 }}
                style={({ pressed }) => [styles.dishShare, active && styles.dishShareActive, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`I ate ${option.spoken === 'all of it' ? 'all' : option.spoken} of the ${item.name}`}
              >
                <Text maxFontSizeMultiplier={1.5} style={[styles.dishShareText, active && styles.dishShareTextActive]}>{option.short}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {onSwap && item.alternatives && item.alternatives.length > 0 ? (
        <View style={styles.altRow}>
          <Text style={styles.altLabel}>Or was it</Text>
          {item.alternatives.map((name) => (
            <Pressable
              key={name}
              onPress={() => onSwap(name)}
              style={({ pressed }) => [styles.altChip, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Change ${item.name} to ${name}`}
            >
              <Text style={styles.altText}>{name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function MealReview(props: MealReviewProps) {
  const { draft, photoUris, tweaks = [], onShares, onAddSearch, addSearchLabel = 'Add another food', onExactItem, onTweak, onCorrect, onSwap } = props;
  const [words, setWords] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const foods = draft.items.filter((item) => !props.isTweak(item));
  const [splitOpen, setSplitOpen] = useState(false);
  const [leftoversOpen, setLeftoversOpen] = useState(false);
  const canLeave = foods.filter(canHaveLeftovers);
  const hasLeftovers = foods.some((item) => item.shareBeforeLeftovers !== undefined);
  const share = commonShare(foods);
  const customShare = !hasLeftovers && (share === null || !SHARES.some((option) => Math.abs(option.value - share) < 0.005));
  const exact = isExactMeal(draft.items);
  const range = exact ? null : estimateRange(draft.totalCalories, draft.uncertaintyPct);
  const editingItem = editingItemId ? draft.items.find((entry) => entry.id === editingItemId) ?? null : null;
  const macros = [
    { label: 'Protein', grams: draft.totalProteinG, kcal: draft.totalProteinG * 4, color: colors.protein },
    { label: 'Carbs', grams: draft.totalCarbsG, kcal: draft.totalCarbsG * 4, color: colors.carbs },
    { label: 'Fat', grams: draft.totalFatG, kcal: draft.totalFatG * 9, color: colors.fat },
  ];
  // Calories typed without macros: three equal colours would claim an even split.
  const noMacros = macros.every((macro) => macro.kcal <= 0);

  return (
    <View style={styles.wrap}>
      {photoUris.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
          {photoUris.map((uri) => (
            <MealPhoto key={uri} uri={uri} style={[styles.photo, photoUris.length === 1 && styles.photoSingle]} />
          ))}
          {props.canAddPhoto ? (
            <Pressable onPress={props.onAddPhoto} style={({ pressed }) => [styles.addPhoto, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Add a photo of another dish or drink">
              <CameraIcon size={20} color={colors.primaryDark} />
              <Text style={styles.addPhotoText}>Side or{'\n'}drink</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : null}

      <View style={styles.hero}>
        <TextInput
          value={draft.title}
          onChangeText={props.onTitle}
          style={styles.title}
          placeholder="Meal name"
          placeholderTextColor={colors.inkMuted}
          multiline
          submitBehavior="blurAndSubmit"
          returnKeyType="done"
          accessibilityLabel="Meal name"
        />
        <Text maxFontSizeMultiplier={1.3} style={styles.kcal} accessibilityLabel={`${Math.round(draft.totalCalories)} kilocalories`}>
          {Math.round(draft.totalCalories).toLocaleString('en-SG')}
          <Text style={styles.kcalUnit}> kcal</Text>
        </Text>
        {range ? (
          <Pressable
            onPress={props.onInfo}
            disabled={!props.onInfo}
            hitSlop={10}
            style={styles.rangeRow}
            accessibilityRole="button"
            accessibilityHint="Explains how accurate this is"
          >
            <Text style={styles.range}>
              Likely {range[0].toLocaleString('en-SG')} to {range[1].toLocaleString('en-SG')}
            </Text>
            {props.onInfo ? (
              <View style={styles.info}>
                <Text maxFontSizeMultiplier={1.2} style={styles.infoText}>i</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        <View style={styles.bar}>
          {macros.map((macro) => (
            <View key={macro.label} style={{ flex: Math.max(0.5, macro.kcal), backgroundColor: noMacros ? colors.surfacePressed : macro.color }} />
          ))}
        </View>
        <View style={styles.macros}>
          {macros.map((macro) => (
            <View key={macro.label} style={styles.macro}>
              <View style={[styles.dot, { backgroundColor: macro.color }]} />
              <Text style={styles.macroText}>
                {macro.label} <Text style={styles.macroValue}>{Math.round(macro.grams)}g</Text>
              </Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.types}>
        {MEAL_TYPES.map((type) => {
          const active = draft.mealType === type;
          return (
            <Pressable
              key={type}
              onPress={() => props.onMealType(type)}
              style={[styles.type, active && styles.typeActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text maxFontSizeMultiplier={1.15} style={[styles.typeText, active && styles.typeTextActive]}>{mealTypeMeta[type].label}</Text>
            </Pressable>
          );
        })}
      </View>

      {props.cost ? (
        <View style={styles.costRow}>
          <Text style={styles.costLabel}>What did it cost?</Text>
          <View style={styles.costBox}>
            <Text style={styles.costPrefix}>S$</Text>
            <TextInput
              value={props.cost.value}
              onChangeText={(value) => props.cost?.onChange(value.replace(',', '.').replace(/[^0-9.]/g, ''))}
              placeholder="0.00"
              placeholderTextColor={colors.inkMuted}
              keyboardType="decimal-pad"
              returnKeyType="done"
              selectTextOnFocus
              maxLength={7}
              style={styles.costInput}
              accessibilityLabel="Meal cost in Singapore dollars, optional"
            />
          </View>
        </View>
      ) : null}

      {onShares ? (
        <View style={styles.shareRow}>
          <Text style={styles.shareLabel}>You ate</Text>
          {SHARES.map((option) => {
            const active = !hasLeftovers && share !== null && Math.abs(share - option.value) < 0.005;
            return (
              <Pressable
                key={option.label}
                onPress={() => onShares(Object.fromEntries(draft.items.map((item) => [item.id, option.value])))}
                style={({ pressed }) => [styles.tweak, active && styles.tweakActive, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`I ate ${option.spoken}`}
              >
                <Text style={[styles.tweakText, active && styles.tweakTextActive]}>{option.label}</Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setSplitOpen(true)}
            style={({ pressed }) => [styles.tweak, customShare && styles.tweakActive, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: customShare }}
            accessibilityLabel="Split with others"
          >
            <Text style={[styles.tweakText, customShare && styles.tweakTextActive]}>
              {customShare ? `Split · ${share === null ? 'by dish' : formatShare(share)}` : 'Split…'}
            </Text>
          </Pressable>
          {props.onLeftovers && canLeave.length > 0 ? (
            <Pressable
              onPress={() => setLeftoversOpen(true)}
              style={({ pressed }) => [styles.tweak, hasLeftovers && styles.tweakActive, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: hasLeftovers }}
              accessibilityLabel="Take off leftovers with a photo"
              testID="leftovers-open"
            >
              <CameraIcon size={15} color={hasLeftovers ? colors.primaryDark : colors.ink} />
              <Text style={[styles.tweakText, hasLeftovers && styles.tweakTextActive]}>Leftovers</Text>
            </Pressable>
          ) : null}
          <LeftoversSheet
            visible={leftoversOpen}
            items={canLeave}
            photoUris={photoUris}
            onClose={() => setLeftoversOpen(false)}
            onApply={(left) => {
              setLeftoversOpen(false);
              props.onLeftovers?.(left);
            }}
          />
          <ShareSheet
            visible={splitOpen}
            items={foods}
            onClose={() => setSplitOpen(false)}
            onApply={(shares) => {
              setSplitOpen(false);
              onShares(shares);
            }}
          />
        </View>
      ) : null}

      <View style={styles.items}>
        {foods.map((item, index) => (
          <View key={item.id} style={index > 0 && styles.itemDivider}>
            <ItemRow
              item={item}
              removable={foods.length > 1}
              onGrams={(grams, from) => props.onGrams(item.id, grams, from)}
              onScale={(factor) => props.onScale(item.id, factor)}
              onEditNutrition={onExactItem ? () => setEditingItemId(item.id) : undefined}
              onSwap={onSwap ? (name) => onSwap(item.id, name) : undefined}
              onShare={
                onShares && foods.length > 1
                  ? (next) => onShares(Object.fromEntries(foods.map((food) => [food.id, food.id === item.id ? next : shareOf(food)])))
                  : undefined
              }
              onRemove={() => props.onRemove(item.id)}
            />
          </View>
        ))}
        {onAddSearch ? (
          <Pressable onPress={onAddSearch} style={({ pressed }) => [styles.addItem, pressed && styles.pressed]} accessibilityRole="button">
            <SearchIcon size={16} color={colors.primaryDark} />
            <Text style={styles.addItemText}>{addSearchLabel}</Text>
          </Pressable>
        ) : null}
      </View>

      {onExactItem ? (
        <EditItemNutritionSheet
          item={editingItem}
          onClose={() => setEditingItemId(null)}
          onSave={(itemId, values) => {
            setEditingItemId(null);
            onExactItem(itemId, values);
          }}
        />
      ) : null}

      {tweaks.length > 0 ? (
        <View style={styles.tweaks}>
          {tweaks.map((tweak) => (
            <Pressable
              key={tweak.id}
              onPress={() => onTweak?.(tweak.id)}
              style={({ pressed }) => [styles.tweak, tweak.active && styles.tweakActive, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: tweak.active }}
            >
              {tweak.active ? <CheckIcon size={13} color={colors.primaryDark} /> : null}
              <Text style={[styles.tweakText, tweak.active && styles.tweakTextActive]}>{tweak.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {props.canCorrect ? (
        <View style={styles.correct}>
          <TextInput
            value={words}
            onChangeText={setWords}
            onSubmitEditing={() => words.trim() && onCorrect?.(words.trim())}
            placeholder="Something off? “brown rice, no egg”"
            placeholderTextColor={colors.inkMuted}
            returnKeyType="send"
            style={styles.correctInput}
            accessibilityLabel="Tell Kaki what to fix"
          />
          <Pressable
            onPress={() => words.trim() && onCorrect?.(words.trim())}
            disabled={!words.trim()}
            style={[styles.send, !words.trim() && styles.sendOff]}
            accessibilityRole="button"
            accessibilityLabel="Update estimate"
          >
            <SendIcon size={16} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}

      {draft.reasoning && !(exact && /\bai\b/i.test(draft.reasoning)) ? (
        <Text style={styles.note}>{draft.reasoning}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.lg },
  costRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  costLabel: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  costBox: { flexDirection: 'row', alignItems: 'center', minHeight: 46, paddingHorizontal: spacing.lg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  costPrefix: { fontSize: 16, fontWeight: '600', color: colors.inkSecondary },
  costInput: { minWidth: 76, paddingVertical: 10, textAlign: 'right', fontSize: 17, fontWeight: '700', color: colors.ink, ...tabularNums },
  photos: { gap: spacing.sm },
  photo: { width: 132, height: 132, borderRadius: radii.lg, backgroundColor: colors.surfacePressed },
  photoSingle: { width: 250, height: 168 },
  addPhoto: {
    width: 92,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  addPhotoText: { fontSize: 13, lineHeight: 17, fontWeight: '600', color: colors.primaryDark, textAlign: 'center' },
  hero: { gap: spacing.xs },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink, padding: 0 },
  kcal: { fontSize: 54, lineHeight: 60, fontWeight: '800', letterSpacing: -2, color: colors.ink, ...tabularNums },
  kcalUnit: { fontSize: 20, fontWeight: '600', letterSpacing: -0.3, color: colors.inkSecondary },
  rangeRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm },
  info: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.inkMuted, alignItems: 'center', justifyContent: 'center' },
  infoText: { fontSize: 13, lineHeight: 16, fontWeight: '700', color: colors.inkSecondary },
  range: { fontSize: 15, lineHeight: 20, color: colors.inkSecondary, ...tabularNums },
  bar: { flexDirection: 'row', gap: 3, height: 8, borderRadius: 4, overflow: 'hidden', marginTop: spacing.md },
  macros: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs, marginTop: spacing.sm },
  macro: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  macroText: { fontSize: 14, color: colors.inkSecondary },
  macroValue: { fontWeight: '700', color: colors.ink, ...tabularNums },
  types: { flexDirection: 'row', backgroundColor: colors.surfaceSubtle, borderRadius: radii.md, padding: 4 },
  type: { flex: 1, minHeight: 40, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  typeActive: { backgroundColor: colors.surface, shadowColor: '#141311', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  typeText: { fontSize: 13, fontWeight: '600', color: colors.inkSecondary },
  typeTextActive: { color: colors.ink, fontWeight: '700' },
  items: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg },
  itemDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  item: { paddingVertical: spacing.lg, gap: spacing.sm },
  itemTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  itemName: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.ink },
  itemKcalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  itemKcal: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink, ...tabularNums },
  unit: { fontSize: 13, fontWeight: '500', color: colors.inkSecondary },
  itemBottom: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  itemSub: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceSubtle, borderRadius: 20 },
  stepBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  grams: { minWidth: 54, textAlign: 'center', fontSize: 15, fontWeight: '700', color: colors.ink, padding: 0, ...tabularNums },
  altRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  altLabel: { fontSize: 13, color: colors.inkSecondary },
  altChip: { minHeight: 34, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 17, backgroundColor: colors.primarySoft },
  altText: { fontSize: 13, fontWeight: '600', color: colors.primaryDark },
  remove: { height: 21, justifyContent: 'center' },
  addItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, borderTopWidth: 1, borderTopColor: colors.divider },
  addItemText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
  dishShares: { flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: colors.surfaceSubtle, borderRadius: radii.pill, padding: 3 },
  dishShare: { minHeight: 32, minWidth: 52, paddingHorizontal: 14, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  dishShareActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primaryBorder },
  dishShareText: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary },
  dishShareTextActive: { color: colors.primaryDark, fontWeight: '700' },
  shareRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  shareLabel: { fontSize: 15, fontWeight: '600', color: colors.ink, marginRight: 2 },
  tweaks: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tweak: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  tweakActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  tweakText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  tweakTextActive: { color: colors.primaryDark },
  correct: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: 26, borderWidth: 1, borderColor: colors.borderStrong, paddingLeft: spacing.lg, paddingRight: 6, minHeight: 52 },
  correctInput: { flex: 1, fontSize: 15, color: colors.ink, paddingVertical: spacing.sm },
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: colors.borderStrong },
  note: { fontSize: 13, lineHeight: 18, color: colors.inkMuted },
  pressed: { opacity: 0.65 },
});
