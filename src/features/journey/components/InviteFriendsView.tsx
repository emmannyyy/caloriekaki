import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { ShareIcon } from '../../../components/AppIcons';
import { Kaki } from '../../../components/kaki';
import { playLogSuccess, playTap } from '../../../services/feedback';
import { INVITE_REQUIRED_DAYS, INVITE_REWARD_CLAMS, normalizeInviteCode } from '../../../services/referrals';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import { afterAllMonths, CLAM_FRIENDS, inviteMessage, isMonthRunning, pendingLine, raftOf, shortDate, uncountedLine } from '../friends';
import { useJourney } from '../look';
import { FriendRaft } from './FriendRaft';

export function InviteFriendsView({ onInputFocus }: { onInputFocus?: () => void } = {}) {
  const { look, referralStatus, refreshReferrals, applyInviteCode, startMonth, startingMonth, hasOtherPlan } = useJourney();
  const [friendCode, setFriendCode] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [applying, setApplying] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [codeProblem, setCodeProblem] = useState<string | null>(null);

  useEffect(() => {
    void refreshReferrals(false);
  }, [refreshReferrals]);

  const code = referralStatus?.code ?? '';
  const redeemed = referralStatus?.redeemed ?? null;
  const qualified = referralStatus?.qualifiedCount ?? 0;
  const free = referralStatus?.freeMonths;
  const raft = free ? raftOf(free) : null;
  const allEarned = free !== undefined && free.monthsEarned >= free.maxMonths;
  const running = isMonthRunning(free?.rewardEndsAt);
  const ready = free?.monthsReady ?? 0;
  const pending = pendingLine(referralStatus?.pendingCount ?? 0);
  const uncounted = referralStatus ? uncountedLine(referralStatus) : null;

  const getMyCode = async () => {
    playTap();
    setLoadingCode(true);
    setCodeProblem(null);
    try {
      const next = await refreshReferrals(true);
      if (!next?.code) setCodeProblem('Couldn’t load your code. Check your internet and try again.');
    } finally {
      setLoadingCode(false);
    }
  };

  const handleShare = async () => {
    if (!code) return;
    playTap();
    try {
      await Share.share({ message: inviteMessage(code, INVITE_REWARD_CLAMS, INVITE_REQUIRED_DAYS) });
    } catch {
      // Dismissed share sheet.
    }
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
      <View style={styles.hero}>
        {raft ? (
          <FriendRaft raft={raft} />
        ) : (
          <>
            <Kaki size={132} pose="wave" mood="proud" stage={look.stage} outfit="buddy_scarf" />
            <Text maxFontSizeMultiplier={1.4} style={styles.heroTitle}>Bring your friends along</Text>
          </>
        )}
        <Text maxFontSizeMultiplier={1.4} style={styles.heroSub}>
          {allEarned
            ? afterAllMonths(qualified)
            : `Otters that float together are called a raft. A friend joins yours after logging on ${INVITE_REQUIRED_DAYS} days with your code.`}
        </Text>
        {code ? (
          <Pressable onPress={() => void handleShare()} style={({ pressed }) => [styles.bigBtn, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Share my code" testID="share-code">
            <ShareIcon size={19} color={colors.inkInverse} />
            <Text maxFontSizeMultiplier={1.3} style={styles.bigBtnText}>Share</Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void getMyCode()}
            disabled={loadingCode}
            style={({ pressed }) => [styles.bigBtn, (pressed || loadingCode) && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Get my code"
            accessibilityState={{ busy: loadingCode }}
          >
            {loadingCode ? <ActivityIndicator size="small" color={colors.inkInverse} /> : <Text maxFontSizeMultiplier={1.3} style={styles.bigBtnText}>Get my code</Text>}
          </Pressable>
        )}
        {codeProblem ? <Text maxFontSizeMultiplier={1.4} style={[styles.feedback, styles.feedbackErr]}>{codeProblem}</Text> : null}
        {code ? (
          <View style={styles.codeBox} accessible accessibilityLabel={`Your code is ${code.split('').join(' ')}`}>
            <Text maxFontSizeMultiplier={1.3} style={styles.codeLabel}>Your code</Text>
            <Text maxFontSizeMultiplier={1.3} style={styles.codeValue} selectable>{code}</Text>
          </View>
        ) : null}
        <Text maxFontSizeMultiplier={1.4} style={styles.heroSub}>
          Each new friend also gets {INVITE_REWARD_CLAMS} clams and the Squad Scarf{qualified < CLAM_FRIENDS ? ', and so do you' : ''}.
        </Text>
      </View>

      {ready > 0 || running ? (
        <View style={styles.card} testID="free-months">
          {running && free ? (
            <Text maxFontSizeMultiplier={1.5} style={styles.cardText}>Your free month is on, until {shortDate(free.rewardEndsAt)}.</Text>
          ) : null}
          {ready > 0 ? (
            <Text maxFontSizeMultiplier={1.5} style={styles.cardTitle}>{ready === 1 ? '1 free month ready' : `${ready} free months ready`}</Text>
          ) : null}
          {ready > 0 && hasOtherPlan ? (
            <Text maxFontSizeMultiplier={1.5} style={styles.cardText}>Saved for when your plan ends.</Text>
          ) : ready > 0 ? (
            <Pressable
              onPress={() => {
                playTap();
                startMonth();
              }}
              disabled={startingMonth}
              style={({ pressed }) => [styles.monthBtn, (pressed || startingMonth) && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={running ? 'Add another free month' : 'Start my free month'}
              accessibilityState={{ busy: startingMonth }}
              testID="start-month"
            >
              {startingMonth ? (
                <ActivityIndicator size="small" color={colors.inkInverse} />
              ) : (
                <Text maxFontSizeMultiplier={1.3} style={styles.bigBtnText}>{running ? 'Add another free month' : 'Start my free month'}</Text>
              )}
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {pending || uncounted ? (
        <View style={styles.waiting}>
          {pending ? <Text maxFontSizeMultiplier={1.5} style={styles.cardText}>{pending}</Text> : null}
          {uncounted ? <Text maxFontSizeMultiplier={1.5} style={styles.cardText}>{uncounted}</Text> : null}
        </View>
      ) : null}

      {/* Friend's code card */}
      <View style={styles.card}>
        <Text maxFontSizeMultiplier={1.35} style={styles.cardTitle}>Have a friend’s code?</Text>
        {redeemed ? (
          <View style={styles.progressBox}>
            <Text maxFontSizeMultiplier={1.3} style={styles.progressTitle}>
              {redeemed.status === 'qualified'
                ? 'Invite unlocked! Rewards are in.'
                : `Code added. ${redeemed.daysLogged} of ${redeemed.daysRequired} days logged`}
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
                : 'Log a meal or workout on each day. You don’t have to do them in a row.'}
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
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  hero: {
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  heroTitle: { fontSize: 20, fontWeight: '800', color: colors.ink, textAlign: 'center', letterSpacing: -0.4 },
  heroSub: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary, textAlign: 'center', maxWidth: 320 },
  bigBtn: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 56,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  bigBtnText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse, textAlign: 'center' },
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
  cardText: { fontSize: 14.5, lineHeight: 20, color: colors.inkSecondary },
  codeBox: {
    alignSelf: 'stretch',
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
  },
  codeLabel: { fontSize: 12.5, fontWeight: '600', color: colors.inkSecondary },
  codeValue: { fontSize: 26, fontWeight: '800', letterSpacing: 4, color: colors.primaryDark, ...tabularNums },
  monthBtn: { minHeight: 50, borderRadius: radii.md, backgroundColor: colors.protein, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  waiting: { gap: spacing.xs, paddingHorizontal: spacing.sm },
  inputRow: { flexDirection: 'row', gap: spacing.sm },
  input: {
    flex: 1,
    minWidth: 0,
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
  pressed: { opacity: 0.8 },
});
