import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../context/AppContext';
import { playGoalComplete, playTap } from '../services/feedback';
import { pageSheetTopInset } from '../theme/platform';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { CheckIcon, XIcon } from './AppIcons';
import { MyKaki, useHoldCelebrations } from '../features/journey';

const PRO = ['Snap every meal, not just 3 a day', 'Chat with Kaki, by text or voice', 'Kaki logs, fixes and plans for you'];
const FREE = 'Search, barcodes, logging by hand, workouts and progress charts stay free either way.';

export function UpgradeSheet({ visible, onClose, onBought }: { visible: boolean; onClose: () => void; onBought?: () => void }) {
  const { pro } = useApp();
  const insets = useSafeAreaInsets();
  useHoldCelebrations(visible);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choice = pro.offers.find((offer) => offer.id === picked) ?? pro.offers[0];

  useEffect(() => {
    if (visible) setPicked(null);
  }, [visible]);

  const done = () => {
    playGoalComplete();
    onClose();
    onBought?.();
  };

  const buy = async () => {
    if (!choice) return;
    playTap();
    setBusy(true);
    const result = await pro.buy(choice.id);
    setBusy(false);
    if (result === 'bought') done();
    else if (result === 'pending') Alert.alert('Almost there', 'Apple is still confirming this. Pro turns on by itself once it goes through.');
    else if (result === 'failed') Alert.alert('That didn’t go through', 'If you were charged, tap Restore and Pro will come back.');
  };

  const restore = async () => {
    playTap();
    setBusy(true);
    const found = await pro.restore();
    setBusy(false);
    if (found) done();
    else Alert.alert('No active plan found', 'Check you’re signed in with the Apple Account you paid with, then try again.');
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingTop: pageSheetTopInset(insets.top) }]}>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          style={[styles.close, { top: pageSheetTopInset(insets.top) + spacing.lg }]}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <XIcon size={18} color={colors.ink} />
        </Pressable>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]}>
          <View style={styles.hero}>
            <MyKaki size={96} pose="cheer" animated />
            <Text style={styles.title}>Otterly Fit Pro</Text>
          </View>

          <View style={styles.perks}>
            {PRO.map((perk) => (
              <View key={perk} style={styles.perk}>
                <CheckIcon size={18} color={colors.protein} strokeWidth={2.6} />
                <Text style={styles.perkText}>{perk}</Text>
              </View>
            ))}
          </View>

          <View style={styles.offers}>
            {pro.offers.map((offer) => {
              const active = offer.id === choice?.id;
              return (
                <Pressable
                  key={offer.id}
                  onPress={() => {
                    playTap();
                    setPicked(offer.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  style={[styles.offer, active && styles.offerActive]}
                >
                  <View style={styles.offerCopy}>
                    <Text style={styles.offerName}>{offer.period === 'year' ? 'Yearly' : 'Monthly'}</Text>
                    {offer.perMonth ? <Text style={styles.small}>Works out to {offer.perMonth} a month</Text> : null}
                  </View>
                  <View style={styles.offerPrice}>
                    <Text style={styles.price}>{offer.price}</Text>
                    {offer.saving ? <Text style={styles.saving}>Save {offer.saving}%</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Pressable onPress={() => void buy()} disabled={busy || !choice} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
            {busy ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Get Pro</Text>}
          </Pressable>

          <Text style={styles.small}>
            {choice ? `${choice.price} is charged to your Apple Account now, then every ${choice.period}, until you cancel. ` : ''}
            Cancel any time in Settings, at least a day before it renews. Daily fair-use limits apply.
          </Text>
          <Text style={styles.small}>{FREE}</Text>

          <View style={styles.links}>
            <Pressable onPress={() => void restore()} disabled={busy} style={styles.link} accessibilityRole="button">
              <Text style={styles.linkText}>Restore</Text>
            </Pressable>
            <Pressable onPress={() => void Linking.openURL('https://www.apple.com/legal/internet-services/itunes/dev/stdeula/')} style={styles.link} accessibilityRole="link">
              <Text style={styles.linkText}>Terms</Text>
            </Pressable>
            <Pressable onPress={() => void Linking.openURL('https://otterlyfit.emmanbuilds.com/privacy')} style={styles.link} accessibilityRole="link">
              <Text style={styles.linkText}>Privacy</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.background },
  close: { position: 'absolute', zIndex: 1, top: spacing.lg, right: spacing.lg, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  body: { padding: spacing.xl, gap: spacing.lg },
  hero: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.lg },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.6, color: colors.ink },
  perks: { gap: spacing.md },
  perk: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  perkText: { flex: 1, fontSize: 16, lineHeight: 22, color: colors.ink },
  offers: { gap: spacing.sm },
  offer: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radii.lg, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  offerActive: { borderColor: colors.primary },
  offerCopy: { flex: 1, gap: 2 },
  offerName: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.ink },
  offerPrice: { alignItems: 'flex-end', gap: 2 },
  price: { fontSize: 18, lineHeight: 23, fontWeight: '700', color: colors.ink, ...tabularNums },
  saving: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.protein },
  button: { minHeight: 54, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse },
  small: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  links: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xl },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary },
  pressed: { opacity: 0.7 },
});
