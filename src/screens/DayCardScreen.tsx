import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, PixelRatio, Pressable, ScrollView, StyleSheet, Switch, Text, useWindowDimensions, View } from 'react-native';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { CheckIcon, ShareIcon } from '../components/AppIcons';
import { DayCard } from '../components/dayCard/DayCard';
import { TemplatePicker, templatePickerHeight } from '../components/dayCard/TemplatePicker';
import { useApp } from '../context/AppContext';
import { FriendsNote, MyKaki, useJourney, useKakiLook } from '../features/journey';
import { DAY_CARD, dayCardHeading, drawDayCard, mealTimes, templateFrom, type DayCardInput, type DayCardNumbers, type DayCardShape, type DayCardTemplate, type DayCardTheme } from '../services/dayCard';
import { playTap } from '../services/feedback';
import { pictureSize, sharePicture } from '../services/sharePicture';
import { loadTrainStore, updateTrainStore, type DayCardChoices } from '../services/trainStore';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';

const FIRST_TIME: DayCardChoices = { shape: 'story', numbers: 'calories', theme: 'light', showTotal: true };
/** Long enough for a phone to open 12 big photos; past this something is wrong. */
const PHOTOS_MS = 15000;
/** A drawn photo still needs a moment to reach the screen before it's captured. */
const DRAW_MS = 120;
/** When the small pictures stop waiting for the big one. */
const SETTLE_MS = 1500;

const SHAPES: Array<[DayCardShape, string]> = [['story', 'Story / TikTok'], ['post', 'Post']];
const THEMES: Array<[DayCardTheme, string]> = [['light', 'Light'], ['dark', 'Dark']];
const NUMBERS: Array<[DayCardNumbers, string]> = [['calories', 'Calories'], ['protein', 'Protein'], ['both', 'Both'], ['none', 'No numbers']];

/** One picture of everything eaten on the chosen day, sized for a story, TikTok or a post. */
export function DayCardScreen() {
  const { todayDateKey, selectedDateKey, todaySummary, goals } = useApp();
  const { stage, outfit } = useKakiLook();
  const { noteShared } = useJourney();
  const look = useMemo(() => ({ stage, outfit }), [stage, outfit]);
  const { width, height } = useWindowDimensions();
  const [choices, setChoices] = useState<DayCardChoices | null>(null);
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set());
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  /** The big picture is drawn, so there's time for the small ones. */
  const [settled, setSettled] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shot = useRef<ViewShotRef | null>(null);
  const drawn = useRef<() => void>(() => {});

  useEffect(() => {
    void loadTrainStore().then((store) => setChoices({ ...FIRST_TIME, ...store.dayCard }));
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  const choose = useCallback((change: Partial<DayCardChoices>) => {
    playTap();
    const next = { ...FIRST_TIME, ...choices, ...change };
    setChoices(next);
    void updateTrainStore(() => ({ dayCard: next }));
  }, [choices]);
  const pickTemplate = useCallback((next: DayCardTemplate) => choose({ template: next }), [choose]);

  const meals = useMemo(
    () => [...todaySummary.meals].sort((a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt)),
    [todaySummary.meals],
  );
  const photos = useMemo(() => Object.fromEntries(meals.map((meal) => [meal.id, meal.photoUri ?? meal.photoUris?.[0]])), [meals]);
  const shown = useMemo(() => meals.filter((meal) => !leftOut.has(meal.id)), [meals, leftOut]);

  const { shape: shapeKey, numbers, showTotal } = choices ?? FIRST_TIME;
  const template = templateFrom(choices?.template);
  const input = useMemo((): DayCardInput | null => {
    if (shown.length === 0) return null;
    const sum = (pick: (meal: (typeof shown)[number]) => number) => shown.reduce((total, meal) => total + pick(meal), 0);
    const times = mealTimes(shown.map((meal) => meal.loggedAt));
    return {
      shape: shapeKey,
      numbers,
      meals: shown.map((meal, i) => ({
        time: times[i],
        id: meal.id,
        title: meal.title,
        calories: meal.totalCalories,
        proteinG: meal.totalProteinG,
        hasPhoto: Boolean(photos[meal.id]) && !broken.has(meal.id),
      })),
      ...dayCardHeading(selectedDateKey, todayDateKey),
      total: showTotal
        ? {
            calories: sum((meal) => meal.totalCalories),
            proteinG: sum((meal) => meal.totalProteinG),
            carbsG: sum((meal) => meal.totalCarbsG),
            fatG: sum((meal) => meal.totalFatG),
            // Part of a day against the whole day's goal would mislead.
            goal: shown.length === meals.length ? goals.caloriesKcal : null,
          }
        : null,
    };
  }, [broken, goals.caloriesKcal, meals.length, numbers, photos, selectedDateKey, shapeKey, showTotal, shown, todayDateKey]);
  const theme = choices?.theme ?? FIRST_TIME.theme;
  const drawing = useMemo(() => (choices && input ? drawDayCard(template.id, input, theme) : null), [choices, input, template, theme]);

  // A photo whose file is gone becomes a coloured tile, never a blank one.
  const photoFailed = useCallback((id: string) => setBroken((now) => new Set(now).add(id)), []);
  const previewReady = useCallback(() => setSettled(true), []);
  const cardReady = useCallback(() => drawn.current(), []);

  const share = async () => {
    if (sharing || !drawing) return;
    playTap();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const allDrawn = new Promise<void>((resolve, reject) => {
      drawn.current = resolve;
      timer = setTimeout(() => reject(new Error('Photos took too long')), PHOTOS_MS);
    });
    setSharing(true);
    try {
      await allDrawn;
      await new Promise((resolve) => setTimeout(resolve, DRAW_MS));
      await sharePicture(await shot.current?.capture?.(), `Otterly-Fit-${selectedDateKey}.png`, 'Share your day', noteShared);
    } catch {
      Alert.alert('Couldn’t share that', 'Please try again in a moment.');
    } finally {
      clearTimeout(timer);
      drawn.current = () => {};
      setSharing(false);
    }
  };

  if (meals.length === 0) {
    return (
      <View style={styles.empty}>
        <MyKaki size={140} pose="eat" bare />
        <Text style={styles.emptyTitle}>Nothing logged for this day yet</Text>
        <Text style={styles.emptyText}>Log a meal, then come back to share your day.</Text>
      </View>
    );
  }

  // Drawn at its real size and shrunk, so what you see is what gets shared.
  const shape = DAY_CARD[shapeKey];
  const k = 1 / PixelRatio.get();
  const real = { width: shape.width * k, height: shape.height * k };
  const scale = Math.min((width - spacing.lg * 2) / real.width, (height * 0.6) / real.height);
  const card = drawing ? { drawing, theme, photos, k, look, onPhotoFailed: photoFailed } : null;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View
          style={[styles.preview, { width: real.width * scale, height: real.height * scale }]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Your picture, with ${shown.length === 1 ? '1 meal' : `${shown.length} meals`}`}
          testID="day-card-preview"
        >
          {card ? (
            <View style={{ ...real, transformOrigin: 'top left', transform: [{ scale }] }}>
              <DayCard {...card} onReady={previewReady} />
            </View>
          ) : choices ? (
            <Text style={styles.pick}>Tap a meal below to put it back.</Text>
          ) : null}
        </View>

        {choices ? (
          <>
            {input && settled ? (
              <TemplatePicker input={input} theme={theme} photos={photos} look={look} value={template.id} onChange={pickTemplate} width={width - spacing.lg * 2} />
            ) : (
              <View style={{ height: templatePickerHeight(shapeKey, width - spacing.lg * 2) }} />
            )}
            <View style={styles.row}>
              <View style={styles.wide}>
                <Choice options={SHAPES} value={choices.shape} onChange={(shape) => choose({ shape })} label="Shape" id="day-card-shape" />
              </View>
              {template.themes ? (
                <View style={styles.narrow}>
                  <Choice options={THEMES} value={choices.theme} onChange={(theme) => choose({ theme })} label="Colours" id="day-card-theme" />
                </View>
              ) : null}
            </View>
            <Choice options={NUMBERS} value={choices.numbers} onChange={(numbers) => choose({ numbers })} label="Numbers on each meal" id="day-card-numbers" />
            <View style={styles.option}>
              <View style={styles.copy}>
                <Text style={styles.name}>Show the day’s total</Text>
                <Text style={styles.text}>Calories, goal and macros, in one line.</Text>
              </View>
              <Switch
                value={choices.showTotal}
                onValueChange={(showTotal) => choose({ showTotal })}
                trackColor={{ false: colors.surfacePressed, true: colors.primary }}
                thumbColor="#FFFFFF"
                accessibilityLabel="Show the day’s total"
                testID="day-card-total"
              />
            </View>
          </>
        ) : null}

        <View style={styles.meals}>
          <Text style={styles.text}>Tap a meal to leave it out or put it back.</Text>
          {meals.map((meal) => {
            const on = !leftOut.has(meal.id);
            return (
              <Pressable
                key={meal.id}
                onPress={() => {
                  playTap();
                  setLeftOut((now) => {
                    const next = new Set(now);
                    if (!next.delete(meal.id)) next.add(meal.id);
                    return next;
                  });
                }}
                style={({ pressed }) => [styles.meal, pressed && styles.pressed]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={meal.title}
                testID={`day-card-meal-${meal.id}`}
              >
                <View style={[styles.tick, on && styles.tickOn]}>{on ? <CheckIcon size={14} color={colors.inkInverse} /> : null}</View>
                <Text style={[styles.mealName, !on && styles.off]} numberOfLines={1}>{meal.title}</Text>
                <Text style={[styles.mealKcal, !on && styles.off]}>{Math.round(meal.totalCalories).toLocaleString('en-SG')} kcal</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          onPress={() => void share()}
          disabled={sharing || !card}
          style={({ pressed }) => [styles.button, (pressed || sharing) && styles.pressed, !card && styles.buttonOff]}
          accessibilityRole="button"
          accessibilityState={{ disabled: sharing || !card, busy: sharing }}
          testID="day-card-share"
        >
          <ShareIcon size={19} color={colors.inkInverse} />
          <Text maxFontSizeMultiplier={1.3} style={styles.buttonText}>{sharing ? 'Making your picture…' : 'Share picture'}</Text>
        </Pressable>
        <FriendsNote />
      </View>

      {sharing && card ? (
        <View style={styles.offscreen} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <ViewShot ref={shot} options={{ format: 'png', quality: 1, ...pictureSize(shape.width, shape.height) }} style={real}>
            <DayCard {...card} onReady={cardReady} />
          </ViewShot>
        </View>
      ) : null}
    </View>
  );
}

function Choice<T extends string>({ options, value, onChange, label, id }: { options: Array<[T, string]>; value: T; onChange: (next: T) => void; label: string; id: string }) {
  return (
    <View style={styles.choice} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(([key, name]) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            style={[styles.segment, on && styles.segmentOn]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            testID={`${id}-${key}`}
          >
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.segmentText, on && styles.segmentTextOn]}>
              {name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  preview: { alignSelf: 'center', borderRadius: radii.md, overflow: 'hidden', backgroundColor: colors.surfaceSubtle },
  pick: { margin: spacing.xl, fontSize: 15, lineHeight: 21, textAlign: 'center', color: colors.inkSecondary },
  row: { flexDirection: 'row', gap: spacing.sm },
  wide: { flex: 1.6 },
  narrow: { flex: 1 },
  choice: { flexDirection: 'row', padding: 4, borderRadius: radii.md, backgroundColor: colors.surfaceSubtle, borderWidth: 1, borderColor: colors.border },
  segment: { flex: 1, minHeight: 40, paddingHorizontal: 4, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  segmentOn: { backgroundColor: colors.surface, ...shadows.soft },
  segmentText: { fontSize: 13.5, fontWeight: '600', color: colors.inkSecondary },
  segmentTextOn: { fontWeight: '700', color: colors.ink },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  copy: { flex: 1, gap: 1 },
  name: { fontSize: 16, fontWeight: '600', color: colors.ink },
  text: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary },
  meals: { paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.divider },
  meal: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  mealName: { flex: 1, fontSize: 15.5, fontWeight: '600', color: colors.ink },
  mealKcal: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary, ...tabularNums },
  off: { color: colors.inkMuted, textDecorationLine: 'line-through' },
  footer: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  button: { flexDirection: 'row', gap: spacing.sm, minHeight: 54, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonOff: { opacity: 0.45 },
  buttonText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
  offscreen: { position: 'absolute', left: -2600, top: 0 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 21, color: colors.inkSecondary, textAlign: 'center' },
});
