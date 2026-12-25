import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { CopyIcon, ShareIcon } from '../../../components/AppIcons';
import { ClamIcon, Kaki } from '../../../components/kaki';
import { playLogSuccess, playTap } from '../../../services/feedback';
import { INVITE_REQUIRED_DAYS, INVITE_REWARD_CLAMS, normalizeInviteCode } from '../../../services/referrals';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import { useJourney } from '../look';

export function InviteFriendsView({ onInputFocus }: { onInputFocus?: () => void } = {}) {
  const { look, referralStatus, refreshReferrals, applyInviteCode } = useJourney();
  const [friendCode, setFriendCode] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [applying, setApplying] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void refreshReferrals(false);
  }, [refreshReferrals]);

  const code = referralStatus?.code ?? '';
  const redeemed = referralStatus?.redeemed ?? null;
  const qualified = referralStatus?.qualifiedCount ?? 0;
  const pending = referralStatus?.pendingCount ?? 0;
  const bonus = referralStatus?.bonusClamsEarned ?? 0;

  const getMyCode = async () => {
    playTap();
    setLoadingCode(true);
    setFeedback(null);
    try {
      const next = await refreshReferrals(true);
      if (!next?.code) {
        setFeedback({ kind: 'err', text: 'Couldn’t load your invite code right now. Check your internet and try again.' });
      }
    } finally {
      setLoadingCode(false);
    }
  };

  const handleShare = async () => {
    if (!code) return;
    playTap();
    try {
      await Share.share({
        message: `Come raise Kaki with me on Otterly Fit! Use my invite code ${code} and we both get ${INVITE_REWARD_CLAMS} clams + the Squad Scarf once you log on ${INVITE_REQUIRED_DAYS} days.`,
      });
    } catch {
      // Dismissed share sheet.
    }
  };

  const handleCopy = async () => {
    if (!code) return;
    playTap();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    await handleShare();
  };

  const handleApply = async () => {
    // The answer shows under the box, where the keyboard would cover it.
    Keyboard.dismiss();
    const cleaned = normalizeInviteCode(friendCode);
    if (cleaned.length < 4) {
      setFeedback({ kind: 'err', text: 'Type your friend’s 6-letter invite code first.' });
      return;
    }
    playTap();
    setApplying(true);
    setFeedback(null);
    try {
      const res = await applyInviteCode(cleaned);
      if (res.ok) {
        playLogSuccess();
        setFriendCode('');
        setFeedback({ kind: 'ok', text: `Code added! Log on ${INVITE_REQUIRED_DAYS} different days so you both earn ${INVITE_REWARD_CLAMS} clams + the Squad Scarf.` });
      } else {
        setFeedback({ kind: 'err', text: res.message });
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <View style={styles.wrap}>
      {/* Hero with Squad Scarf Kaki */}
      <View style={styles.hero}>
        <Kaki size={132} pose="wave" mood="proud" stage={look.stage} outfit="buddy_scarf" />
        <Text maxFontSizeMultiplier={1.35} style={styles.heroTitle}>Invite a friend, match scarves</Text>
        <Text maxFontSizeMultiplier={1.3} style={styles.heroSub}>
          Both of you unlock the Squad Scarf and {INVITE_REWARD_CLAMS} clams once your friend logs on {INVITE_REQUIRED_DAYS} different days.
        </Text>
        <View style={styles.rewardRow}>
          <View style={styles.rewardPill}>
            <ClamIcon size={15} />
            <Text maxFontSizeMultiplier={1.2} style={styles.rewardText}>+{INVITE_REWARD_CLAMS} clams each</Text>
          </View>
          <View style={styles.rewardPill}>
            <Text maxFontSizeMultiplier={1.2} style={styles.rewardText}>Squad Scarf</Text>
          </View>
        </View>
      </View>

      {/* Your code card */}
      <View style={styles.card}>
        <Text maxFontSizeMultiplier={1.35} style={styles.cardTitle}>Your invite code</Text>
        {code ? (
          <>
            <View style={styles.codeBox}>
              <Text maxFontSizeMultiplier={1.3} style={styles.codeValue} selectable>
                {code}
              </Text>
            </View>
            <View style={styles.btnRow}>
              <Pressable onPress={() => void handleShare()} style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]} accessibilityRole="button">
                <ShareIcon size={16} color={colors.inkInverse} />
                <Text maxFontSizeMultiplier={1.25} style={styles.primaryBtnText}>Share code</Text>
              </Pressable>
              <Pressable onPress={() => void handleCopy()} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]} accessibilityRole="button">
                <CopyIcon size={16} color={colors.ink} />
                <Text maxFontSizeMultiplier={1.25} style={styles.secondaryBtnText}>{copied ? 'Ready!' : 'Send'}</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <Pressable
            onPress={() => void getMyCode()}
            disabled={loadingCode}
            style={({ pressed }) => [styles.primaryBtn, (pressed || loadingCode) && styles.pressed]}
            accessibilityRole="button"
          >
            {loadingCode ? (
              <ActivityIndicator size="small" color={colors.inkInverse} />
            ) : (
              <Text maxFontSizeMultiplier={1.25} style={styles.primaryBtnText}>Get my invite code</Text>
            )}
          </Pressable>
        )}

        <View style={styles.statsRow}>
          <View style={styles.stat}>
            <Text maxFontSizeMultiplier={1.2} style={styles.statVal}>{qualified}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.statLbl}>Unlocked</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.stat}>
            <Text maxFontSizeMultiplier={1.2} style={styles.statVal}>{pending}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.statLbl}>In progress</Text>
          </View>
          <View style={styles.statDiv} />
          <View style={styles.stat}>
            <Text maxFontSizeMultiplier={1.2} style={styles.statVal}>{bonus}</Text>
            <Text maxFontSizeMultiplier={1.2} style={styles.statLbl}>Bonus clams</Text>
          </View>
        </View>
      </View>

      {/* Friend's code card */}
      <View style={styles.card}>
        <Text maxFontSizeMultiplier={1.35} style={styles.cardTitle}>Have a friend’s code?</Text>
        {redeemed ? (
          <View style={styles.progressBox}>
            <Text maxFontSizeMultiplier={1.3} style={styles.progressTitle}>
              {redeemed.status === 'qualified'
                ? 'Invite unlocked! Rewards are in.'
                : `Code applied — ${redeemed.daysLogged} of ${redeemed.daysRequired} active days`}
            </Text>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.barFill,
                  {
                    width: `${Math.min(100, Math.max(8, (redeemed.daysLogged / Math.max(1, redeemed.daysRequired)) * 100))}%`,
                    backgroundColor: redeemed.status === 'qualified' ? colors.protein : colors.primary,
                  },
                ]}
              />
            </View>
            <Text maxFontSizeMultiplier={1.25} style={styles.progressSub}>
              {redeemed.status === 'qualified'
                ? `You both got +${redeemed.rewardClams} clams and the Squad Scarf.`
                : 'Checked automatically on the server each day you log a meal or workout.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.inputRow}>
              <TextInput
                value={friendCode}
                onChangeText={(text) => setFriendCode(text.toUpperCase())}
                placeholder="e.g. KAKI28"
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={10}
                returnKeyType="done"
                onFocus={onInputFocus}
                onSubmitEditing={() => void handleApply()}
                style={styles.input}
                accessibilityLabel="Friend's invite code"
              />
              <Pressable
                onPress={() => void handleApply()}
                disabled={applying}
                style={({ pressed }) => [styles.applyBtn, (pressed || applying) && styles.pressed]}
                accessibilityRole="button"
              >
                {applying ? (
                  <ActivityIndicator size="small" color={colors.inkInverse} />
                ) : (
                  <Text maxFontSizeMultiplier={1.2} style={styles.applyText}>Apply</Text>
                )}
              </Pressable>
            </View>
            {feedback ? (
              <Text maxFontSizeMultiplier={1.25} style={[styles.feedback, feedback.kind === 'ok' ? styles.feedbackOk : styles.feedbackErr]}>
                {feedback.text}
              </Text>
            ) : null}
          </>
        )}
      </View>

      <Text maxFontSizeMultiplier={1.2} style={styles.note}>
        Cosmetic rewards only — no cash or Pro subscriptions included.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  hero: {
    alignItems: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  heroTitle: { fontSize: 20, fontWeight: '800', color: colors.ink, textAlign: 'center', letterSpacing: -0.4 },
  heroSub: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary, textAlign: 'center', maxWidth: 300 },
  rewardRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  rewardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.carbsBorder,
  },
  rewardText: { fontSize: 12.5, fontWeight: '700', color: colors.carbsDark },
  card: {
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  codeBox: {
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
  },
  codeValue: { fontSize: 26, fontWeight: '800', letterSpacing: 4, color: colors.primaryDark, ...tabularNums },
  btnRow: { flexDirection: 'row', gap: spacing.sm },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: 46,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
  },
  primaryBtnText: { fontSize: 14.5, fontWeight: '700', color: colors.inkInverse },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
  },
  secondaryBtnText: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  statsRow: { flexDirection: 'row', alignItems: 'center', paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider },
  stat: { flex: 1, alignItems: 'center', gap: 1 },
  statDiv: { width: 1, height: 28, backgroundColor: colors.divider },
  statVal: { fontSize: 20, fontWeight: '800', color: colors.ink, ...tabularNums },
  statLbl: { fontSize: 11.5, color: colors.inkSecondary },
  inputRow: { flexDirection: 'row', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceSubtle,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 1.5,
    color: colors.ink,
  },
  applyBtn: {
    minWidth: 84,
    minHeight: 46,
    borderRadius: radii.md,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  applyText: { fontSize: 14.5, fontWeight: '700', color: colors.inkInverse },
  progressBox: { gap: spacing.xs, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder },
  progressTitle: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surface, overflow: 'hidden', marginVertical: 2 },
  barFill: { height: 8, borderRadius: 4 },
  progressSub: { fontSize: 12.5, lineHeight: 17, color: colors.inkSecondary },
  feedback: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  feedbackOk: { color: colors.protein },
  feedbackErr: { color: colors.danger },
  note: { fontSize: 12, color: colors.inkMuted, textAlign: 'center', paddingHorizontal: spacing.md },
  pressed: { opacity: 0.8 },
});
