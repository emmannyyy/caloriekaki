import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { ChevronRightIcon, HeartIcon } from '../../components/AppIcons';
import { useApp } from '../../context/AppContext';
import { playTap } from '../../services/feedback';
import { colors, spacing } from '../../theme/tokens';
import { body, useBodyStore } from './store';
import { bodyToday, todayNote } from './today';

/** One quiet line on Today, only on a day that's clearly off this person's usual. */
export function BodyNote({ onOpen }: { onOpen: () => void }) {
  const { todayDateKey } = useApp();
  const { history } = useBodyStore();
  const note = history ? todayNote(bodyToday(history, todayDateKey)) : null;
  if (!note) return null;
  return (
    <Pressable
      onPress={() => {
        playTap();
        body.requestOpen();
        onOpen();
      }}
      accessibilityRole="button"
      accessibilityHint="Opens Body"
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <HeartIcon size={17} color={colors.inkSecondary} />
      <Text style={styles.text}>{note}</Text>
      <ChevronRightIcon size={16} color={colors.inkMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xs },
  text: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  pressed: { opacity: 0.6 },
});
