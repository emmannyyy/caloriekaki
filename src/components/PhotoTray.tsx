import React from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View, type ImageStyle, type StyleProp } from 'react-native';
import { Image } from 'expo-image';
import type { PhotoPick } from '../services/photoPicks';
import { colors, radii, spacing } from '../theme/tokens';
import { XIcon } from './AppIcons';

/** A photo as a small picture. Loads at the size shown, and doesn't blink when its file moves. */
export function PhotoThumb({ uri, style }: { uri: string; style?: StyleProp<ImageStyle> }) {
  return <Image source={uri} style={[styles.thumb, style]} contentFit="cover" enforceEarlyResizing cachePolicy="memory" accessibilityIgnoresInvertColors />;
}

/** Android opens one album at a time, so a slow pick there can only be waited for or removed. */
const canPickAgain = (pick: PhotoPick) => pick.state === 'failed' || Platform.OS !== 'android';

/** Photos on their way from the album, in the place they will appear. */
export function PhotosOnTheWay({
  pick,
  onCamera = false,
  onAgain,
  onRemove,
}: {
  pick: PhotoPick;
  onCamera?: boolean;
  onAgain: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  if (pick.state === 'opening') return null;
  const ink = onCamera && styles.onDark;
  const failed = pick.state === 'failed';
  const stuck = failed || pick.state === 'slow';
  return (
    <View style={styles.way} testID={`photos-${pick.state}`}>
      <View style={styles.wayRow}>
        <View style={[styles.thumb, styles.waiting, onCamera && styles.waitingOnCamera]}>
          {failed ? (
            <Text style={[styles.mark, ink]}>!</Text>
          ) : (
            <ActivityIndicator size="small" color={onCamera ? '#FFFFFF' : colors.primary} />
          )}
        </View>
        <View style={styles.copy} accessibilityLiveRegion="polite">
          <Text style={[styles.title, ink]}>
            {failed ? 'Couldn’t get your photos' : pick.state === 'slow' ? 'Still getting your photos…' : 'Getting your photos…'}
          </Text>
          {stuck ? (
            <Text style={[styles.text, onCamera && styles.textOnDark]}>
              {failed
                ? 'Check your internet, then pick them again.'
                : `Photos stored online take longer.${onCamera ? ' You can leave, they’ll be on Today.' : ''}`}
            </Text>
          ) : null}
        </View>
        {stuck ? <RemoveButton dark={onCamera} label="Stop getting these photos" testID="photos-remove" onPress={() => onRemove(pick.id)} /> : null}
      </View>
      {stuck && canPickAgain(pick) ? (
        <Pressable
          onPress={() => onAgain(pick.id)}
          style={({ pressed }) => [styles.button, styles.again, pressed && styles.pressed]}
          accessibilityRole="button"
          testID="photos-try-again"
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The one question several photos need: one meal, or a meal each. */
export function SameMeal({
  photoUris,
  onCamera = false,
  onOne,
  onSeparate,
  onRemove,
}: {
  photoUris: string[];
  onCamera?: boolean;
  onOne: () => void;
  onSeparate: () => void;
  onRemove: () => void;
}) {
  return (
    <View style={styles.way} testID="same-meal">
      <View style={styles.wayRow}>
        <View style={styles.photos}>
          {photoUris.map((uri, index) => (
            <PhotoThumb key={index} uri={uri} />
          ))}
        </View>
        <RemoveButton dark={onCamera} label={`Remove these ${photoUris.length} photos`} testID="same-meal-remove" onPress={onRemove} />
      </View>
      <Text style={[styles.question, onCamera && styles.onDark]} accessibilityLiveRegion="polite">
        {photoUris.length} photos. Same meal?
      </Text>
      <View style={styles.answers}>
        <Pressable
          onPress={onOne}
          style={({ pressed }) => [styles.button, styles.answer, pressed && styles.pressed]}
          accessibilityRole="button"
          testID="same-meal-one"
        >
          <Text style={styles.buttonText}>One meal</Text>
        </Pressable>
        <Pressable
          onPress={onSeparate}
          style={({ pressed }) => [styles.button, styles.answer, pressed && styles.pressed]}
          accessibilityRole="button"
          testID="same-meal-separate"
        >
          <Text style={styles.buttonText}>Separate meals</Text>
        </Pressable>
      </View>
    </View>
  );
}

function RemoveButton({ dark, label, testID, onPress }: { dark: boolean; label: string; testID: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
    >
      <XIcon size={16} color={dark ? '#FFFFFF' : colors.inkSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 56, height: 56, borderRadius: radii.md, backgroundColor: colors.surfaceSubtle },
  way: { gap: spacing.md },
  wayRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  waiting: { alignItems: 'center', justifyContent: 'center' },
  waitingOnCamera: { backgroundColor: 'rgba(255,255,255,0.16)' },
  mark: { fontSize: 20, fontWeight: '800', color: colors.inkSecondary },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15.5, lineHeight: 20, fontWeight: '700', color: colors.ink },
  text: { fontSize: 13.5, lineHeight: 18, color: colors.inkSecondary },
  onDark: { color: '#FFFFFF' },
  textOnDark: { color: 'rgba(255,255,255,0.8)' },
  photos: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  question: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.ink },
  answers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  answer: { flexGrow: 1, alignItems: 'center' },
  button: {
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    justifyContent: 'center',
  },
  again: { alignSelf: 'flex-start', minHeight: 44 },
  buttonText: { fontSize: 15.5, fontWeight: '700', color: colors.primaryDark },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
});
