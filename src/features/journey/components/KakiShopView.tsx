import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ClamIcon, Kaki, type KakiAccessory, type KakiBackground, type KakiOutfit, type KakiPet } from '../../../components/kaki';
import { playShopBuy, playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import type { Journey } from '../engine';
import { useJourney } from '../look';
import { isItemUnlocked, shopItemsBySlot, type ShopItem, type ShopSlot } from '../shop';

const SLOTS: ReadonlyArray<{ id: ShopSlot; label: string }> = [
  { id: 'outfit', label: 'Outfits' },
  { id: 'accessory', label: 'Gear' },
  { id: 'pet', label: 'Pets' },
  { id: 'background', label: 'Places' },
];

export function KakiShopView({ journey, onOpenInvite }: { journey: Journey; onOpenInvite: () => void }) {
  const { look, clams, ownedItemIds, referralStatus, buyItem, equip } = useJourney();
  const [slot, setSlot] = useState<ShopSlot>('outfit');
  const [previewItem, setPreviewItem] = useState<ShopItem | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const items = shopItemsBySlot(slot);
  const unlocks = {
    journey,
    ownedIds: ownedItemIds,
    inviteOutfitUnlocked: referralStatus?.inviteOutfitUnlocked ?? false,
    qualifiedFriends: referralStatus?.qualifiedCount ?? 0,
  };

  const isEquipped = (item: ShopItem): boolean => {
    if (item.slot === 'outfit') return look.outfit === item.key;
    if (item.slot === 'accessory') return look.accessory === item.key;
    if (item.slot === 'pet') return look.pet === item.key;
    return look.background === item.key;
  };

  const previewLook = {
    stage: look.stage,
    vibe: look.vibe,
    outfit: previewItem?.slot === 'outfit' ? (previewItem.key as KakiOutfit) : look.outfit,
    accessory: previewItem?.slot === 'accessory' ? (previewItem.key as KakiAccessory) : look.accessory,
    pet: previewItem?.slot === 'pet' ? (previewItem.key as KakiPet) : look.pet,
    background: previewItem?.slot === 'background' ? (previewItem.key as KakiBackground) : look.background,
  };

  const handleAction = async (item: ShopItem) => {
    const unlocked = isItemUnlocked(item, unlocks);
    if (unlocked) {
      playTap();
      const currentlyEquipped = isEquipped(item);
      equip(item.slot, currentlyEquipped ? 'none' : item.key);
      setNote(currentlyEquipped ? `Took off ${item.name}` : `Kaki's wearing ${item.name}!`);
      return;
    }
    if (item.source === 'invite' || item.source === 'friends') {
      playTap();
      onOpenInvite();
      return;
    }
    if (item.source === 'streak') {
      playTap();
      setNote(`Keep going: ${item.streakText ?? 'streak unlock'}`);
      return;
    }
    if (clams.balance < item.price) {
      playTap();
      setNote(`Need ${item.price - clams.balance} more clams for ${item.name}`);
      return;
    }
    const bought = await buyItem(item.id);
    if (bought) {
      playShopBuy();
      equip(item.slot, item.key);
      setPreviewItem(null);
      setNote(`Got ${item.name}! Equipped on Kaki.`);
    }
  };

  return (
    <View style={styles.wrap}>
      {/* Live Try-On Stage */}
      <View style={styles.stage}>
        <View style={styles.balancePill}>
          <ClamIcon size={16} />
          <Text maxFontSizeMultiplier={1.2} style={styles.balanceText}>
            {clams.balance.toLocaleString('en-SG')} clams
          </Text>
        </View>
        <View style={styles.kakiFrame}>
          <Kaki
            size={188}
            pose="wave"
            mood="happy"
            stage={previewLook.stage}
            outfit={previewLook.outfit}
            accessory={previewLook.accessory}
            pet={previewLook.pet}
            background={previewLook.background}
            vibe={previewLook.vibe}
          />
        </View>
        {note ? (
          <Text maxFontSizeMultiplier={1.35} style={styles.helperText}>
            {note}
          </Text>
        ) : previewItem ? (
          <View style={styles.tryRow}>
            <Text maxFontSizeMultiplier={1.3} style={styles.tryText} numberOfLines={1}>
              Trying: {previewItem.name}
            </Text>
            <Pressable
              onPress={() => {
                playTap();
                setPreviewItem(null);
              }}
              hitSlop={8}
              accessibilityRole="button"
            >
              <Text maxFontSizeMultiplier={1.3} style={styles.resetLink}>Reset</Text>
            </Pressable>
          </View>
        ) : (
          <Text maxFontSizeMultiplier={1.35} style={styles.helperText}>
            Tap any item to try it on Kaki. Earn clams from meals, water, protein &amp; workouts.
          </Text>
        )}
      </View>

      {/* Category Chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.slotRow}>
        {SLOTS.map((entry) => {
          const active = entry.id === slot;
          return (
            <Pressable
              key={entry.id}
              onPress={() => {
                playTap();
                setSlot(entry.id);
                setNote(null);
              }}
              style={[styles.slotChip, active && styles.slotChipActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text maxFontSizeMultiplier={1.25} style={[styles.slotText, active && styles.slotTextActive]}>
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Item Grid */}
      <View style={styles.grid}>
        {items.map((item) => {
          const unlocked = isItemUnlocked(item, unlocks);
          const worn = unlocked && isEquipped(item);
          const previewing = previewItem?.id === item.id;
          const canAfford = item.source === 'shop' && clams.balance >= item.price;

          return (
            <Pressable
              key={item.id}
              onPress={() => {
                playTap();
                setPreviewItem(item);
                setNote(null);
              }}
              style={({ pressed }) => [
                styles.card,
                worn && styles.cardWorn,
                previewing && styles.cardPreview,
                pressed && styles.pressed,
              ]}
              // Trying it on is only visual. As one big button, this card hid Buy from VoiceOver.
              accessible={false}
            >
              <View style={styles.thumb}>
                <Kaki
                  size={74}
                  pose="idle"
                  stage={look.stage}
                  outfit={item.slot === 'outfit' ? (item.key as KakiOutfit) : look.outfit}
                  accessory={item.slot === 'accessory' ? (item.key as KakiAccessory) : undefined}
                  pet={item.slot === 'pet' ? (item.key as KakiPet) : undefined}
                  background={item.slot === 'background' ? (item.key as KakiBackground) : undefined}
                />
              </View>
              <Text maxFontSizeMultiplier={1.25} style={styles.itemName} numberOfLines={1}>
                {item.name}
              </Text>
              <Text maxFontSizeMultiplier={1.2} style={styles.itemDesc} numberOfLines={2}>
                {item.shortDesc}
              </Text>
              <Pressable
                onPress={() => void handleAction(item)}
                style={({ pressed }) => [
                  styles.cta,
                  worn && styles.ctaWorn,
                  !unlocked && item.source === 'shop' && !canAfford && styles.ctaLocked,
                  !unlocked && item.source === 'streak' && styles.ctaStreak,
                  !unlocked && (item.source === 'invite' || item.source === 'friends') && styles.ctaInvite,
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: worn }}
                accessibilityLabel={
                  unlocked
                    ? `${worn ? 'Wearing' : 'Wear'} ${item.name}`
                    : item.source === 'shop'
                      ? `Buy ${item.name}, ${item.price} clams`
                      : `${item.name}. ${item.source === 'invite' ? 'Invite a friend to unlock' : item.source === 'friends' ? `Locked. Bring ${item.friends} friends to unlock` : item.streakText}`
                }
              >
                {unlocked ? (
                  <Text maxFontSizeMultiplier={1.2} style={[styles.ctaText, worn && styles.ctaTextWorn]}>
                    {worn ? 'Wearing' : 'Wear'}
                  </Text>
                ) : item.source === 'shop' ? (
                  <View style={styles.priceRow}>
                    <ClamIcon size={13} />
                    <Text maxFontSizeMultiplier={1.2} style={[styles.ctaText, !canAfford && styles.ctaTextMuted]}>
                      {item.price}
                    </Text>
                  </View>
                ) : item.source === 'invite' ? (
                  <Text maxFontSizeMultiplier={1.2} style={[styles.ctaText, styles.ctaTextInvite]}>
                    Invite
                  </Text>
                ) : item.source === 'friends' ? (
                  <Text maxFontSizeMultiplier={1.2} style={[styles.ctaText, styles.ctaTextInvite]}>
                    {item.friends} friends
                  </Text>
                ) : (
                  <Text maxFontSizeMultiplier={1.15} style={[styles.ctaText, styles.ctaTextStreak]} numberOfLines={1}>
                    {item.streakText}
                  </Text>
                )}
              </Pressable>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  stage: {
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  balancePill: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.carbsBorder,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  balanceText: { fontSize: 13, fontWeight: '800', color: colors.carbsDark, ...tabularNums },
  kakiFrame: {
    width: 188,
    height: 188,
    borderRadius: radii.xl,
    overflow: 'hidden',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  tryText: { fontSize: 13.5, fontWeight: '700', color: colors.ink },
  resetLink: { fontSize: 13.5, fontWeight: '700', color: colors.primaryDark },
  helperText: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, textAlign: 'center', marginTop: 2 },
  slotRow: { gap: spacing.sm, paddingVertical: 2 },
  slotChip: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  slotChipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  slotText: { fontSize: 14, fontWeight: '700', color: colors.inkSecondary },
  slotTextActive: { color: colors.inkInverse },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: {
    width: '48.6%',
    alignItems: 'center',
    gap: 5,
    padding: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  cardWorn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  cardPreview: { borderColor: colors.ink },
  thumb: {
    width: 78,
    height: 78,
    borderRadius: radii.md,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  itemName: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  itemDesc: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary, textAlign: 'center', minHeight: 32 },
  cta: {
    alignSelf: 'stretch',
    minHeight: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    marginTop: 2,
  },
  ctaWorn: { backgroundColor: colors.protein },
  ctaLocked: { backgroundColor: colors.surfaceSubtle },
  ctaStreak: { backgroundColor: colors.surfaceSubtle },
  ctaInvite: { backgroundColor: colors.fatSoft, borderWidth: 1, borderColor: colors.fatBorder },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ctaText: { fontSize: 13, fontWeight: '700', color: colors.inkInverse, ...tabularNums },
  ctaTextWorn: { color: colors.inkInverse },
  ctaTextMuted: { color: colors.inkSecondary },
  ctaTextStreak: { color: colors.inkSecondary, fontSize: 11.5 },
  ctaTextInvite: { color: colors.fatDark },
  pressed: { opacity: 0.78 },
});
