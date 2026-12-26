import { memo, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { shrinkPhoto } from '../../ai/imagePrep';
import { DAY_CARD, DAY_CARD_TEMPLATES, drawDayCard, type DayCardInput, type DayCardShape, type DayCardTemplate, type DayCardTheme } from '../../services/dayCard';
import { colors, radii, spacing } from '../../theme/tokens';
import { DayCard, type CardPhotos, type DayCardProps } from './DayCard';

/** The longest side of a photo in a thumbnail, sharp enough for the tallest one. */
const SMALL_SIDE = 360;
const NAME_HEIGHT = 20;
const small = new Map<string, string>();

/** A tiny copy of each photo, made once and shared by all the thumbnails. They turn up one by one. */
function useSmallPhotos(photos: CardPhotos['photos']): CardPhotos['photos'] {
  const [made, setMade] = useState(0);
  useEffect(() => {
    let gone = false;
    void (async () => {
      let fresh = 0;
      for (const uri of new Set(Object.values(photos))) {
        if (gone) return;
        if (!uri || small.has(uri)) continue;
        try {
          small.set(uri, await shrinkPhoto(uri, SMALL_SIDE));
        } catch {
          // The thumbnail keeps its plain square.
          continue;
        }
        fresh += 1;
        // The first few straight away, then in batches: every update draws all the thumbnails again.
        if (fresh === 1 || fresh % 4 === 0) setMade((n) => n + 1);
      }
      if (!gone && fresh > 0) setMade((n) => n + 1);
    })();
    return () => {
      gone = true;
    };
  }, [photos]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `made` says the shared map has grown.
  return useMemo(() => Object.fromEntries(Object.entries(photos).map(([id, uri]) => [id, uri && small.get(uri)])), [photos, made]);
}

export interface TemplatePickerProps {
  input: DayCardInput;
  theme: DayCardTheme;
  photos: CardPhotos['photos'];
  look: DayCardProps['look'];
  value: DayCardTemplate;
  onChange: (template: DayCardTemplate) => void;
  /** Room for the whole row. */
  width: number;
}

const GAP = 10;
const thumbWidth = (width: number) => Math.min(84, (width - GAP * (DAY_CARD_TEMPLATES.length - 1)) / DAY_CARD_TEMPLATES.length);

/** Its height before it's there, so nothing jumps when it turns up. */
export const templatePickerHeight = (shape: DayCardShape, width: number) =>
  (thumbWidth(width) * DAY_CARD[shape].height) / DAY_CARD[shape].width + NAME_HEIGHT + spacing.xs * 2;

/** The person's own day in every template, small. Tap one to use it. */
export const TemplatePicker = memo(function TemplatePicker({ input, theme, photos, look, value, onChange, width }: TemplatePickerProps) {
  const tiny = useSmallPhotos(photos);
  const card = DAY_CARD[input.shape];
  const w = thumbWidth(width);
  const drawings = useMemo(() => DAY_CARD_TEMPLATES.map(({ id }) => drawDayCard(id, input, theme)), [input, theme]);
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Style">
      {DAY_CARD_TEMPLATES.map(({ id, name }, i) => {
        const on = id === value;
        return (
          <Pressable
            key={id}
            onPress={() => onChange(id)}
            style={({ pressed }) => [{ width: w }, pressed && styles.pressed]}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={name}
            testID={`day-card-template-${id}`}
          >
            <View style={[styles.frame, { width: w, height: (w * card.height) / card.width }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <DayCard drawing={drawings[i]} theme={theme} photos={tiny} k={w / card.width} look={look} />
              <View style={[styles.ring, on && styles.ringOn]} />
            </View>
            <Text maxFontSizeMultiplier={1.2} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.name, on && styles.nameOn]}>
              {name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: GAP, paddingVertical: spacing.xs },
  frame: { borderRadius: radii.xs, overflow: 'hidden' },
  ring: { ...StyleSheet.absoluteFill, borderRadius: radii.xs, borderWidth: 1, borderColor: 'rgba(20, 19, 17, 0.12)' },
  ringOn: { borderWidth: 2.5, borderColor: colors.primary },
  name: { paddingTop: 5, minHeight: NAME_HEIGHT, fontSize: 12, fontWeight: '500', textAlign: 'center', color: colors.inkSecondary },
  nameOn: { fontWeight: '700', color: colors.ink },
  pressed: { opacity: 0.78 },
});
