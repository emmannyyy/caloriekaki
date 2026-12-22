import React from 'react';
import { InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme/tokens';

/** Pass to a TextInput's inputAccessoryViewID. iPhone number pads have no Done key. */
export const numberPadDone = (screen: string) => (Platform.OS === 'ios' ? `done-${screen}` : undefined);

/** Render once, with the same name, on any screen or modal with number fields. */
export function NumberPadDone({ screen }: { screen: string }) {
  const id = numberPadDone(screen);
  if (!id) return null;
  return (
    <InputAccessoryView nativeID={id} backgroundColor={colors.surface}>
      <View style={styles.bar}>
        <Pressable onPress={() => Keyboard.dismiss()} hitSlop={8} style={styles.button} accessibilityRole="button">
          <Text style={styles.text}>Done</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  button: { minHeight: 44, justifyContent: 'center' },
  text: { fontSize: 17, fontWeight: '700', color: colors.primaryDark },
});
