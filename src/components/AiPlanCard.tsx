import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AI_PLAN_IDS, AI_PLANS, fetchGoUsage, testPlanKey, type AiPlanId, type PlanUsage } from '../ai/aiPlans';
import { useApp } from '../context/AppContext';
import { playGoalComplete, playTap } from '../services/feedback';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { CheckIcon, ChevronRightIcon } from './AppIcons';

interface PlanDetails {
  find: string;
  billing?: string;
  connectorNote?: string;
  linkLabel?: string;
  linkUrl?: string;
  shares: string;
  placeholder: string;
}

/** Shown before a key is saved. Apple requires naming who receives the data. */
const DETAILS: Record<AiPlanId, PlanDetails> = {
  token_pass: {
    find: 'In your Vercel dashboard, open AI Gateway, then API Keys, and create a key.',
    shares:
      'Your meal photos, descriptions and Coach chats go straight from this phone to Vercel and the AI provider it uses. Vercel asks people not to send health information, so Kaki’s saved notes, such as allergies, are not sent and Kaki can’t see them.',
    placeholder: 'Paste your AI Gateway key',
  },
  opencode_go: {
    find: 'In the OpenCode Console, open the account menu, then API keys, and create a personal key.',
    shares:
      'Your meal photos, descriptions, Coach chats and Kaki’s saved notes go straight from this phone to OpenCode and the AI provider it uses. OpenCode makes Go for coding agents and may limit other apps, so use it at your own discretion.',
    placeholder: 'Paste your OpenCode key',
  },
  claude: {
    find: 'Sign in to the Claude Platform, open API keys, and create a key.',
    billing: "Uses an API key, billed by Anthropic. A Claude Pro subscription doesn't include this.",
    connectorNote: 'Have Claude Pro or Max? Use the connector below instead.',
    linkLabel: 'Get a Claude API key',
    linkUrl: 'https://platform.claude.com/keys/api-keys',
    shares:
      'Your meal photos, descriptions and Coach chats go straight from this phone to Anthropic. Kaki’s saved notes, such as allergies, are not sent and Kaki can’t see them.',
    placeholder: 'Paste your Anthropic API key',
  },
  openai: {
    find: 'Sign in to the OpenAI Platform, open API keys, and create a secret key.',
    billing: "Uses an API key, billed by OpenAI. A ChatGPT Plus subscription doesn't include this.",
    linkLabel: 'Get an OpenAI API key',
    linkUrl: 'https://platform.openai.com/api-keys',
    shares:
      'Your meal photos, descriptions and Coach chats go straight from this phone to OpenAI. Kaki’s saved notes, such as allergies, are not sent and Kaki can’t see them.',
    placeholder: 'Paste your OpenAI API key',
  },
};

export function AiPlanCard() {
  const { aiPlans, setAiPlans } = useApp();
  const [open, setOpen] = useState<AiPlanId | null>(null);
  const [draft, setDraft] = useState('');
  const [testing, setTesting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [usage, setUsage] = useState<PlanUsage[]>([]);
  const goKey = aiPlans.keys.opencode_go;

  useEffect(() => {
    let current = true;
    setUsage([]);
    if (goKey && open === 'opencode_go') void fetchGoUsage(goKey).then((next) => current && setUsage(next));
    return () => {
      current = false;
    };
  }, [goKey, open]);

  const toggle = (id: AiPlanId) => {
    playTap();
    setOpen(open === id ? null : id);
    setDraft('');
    setProblem(null);
  };

  const connect = async (id: AiPlanId) => {
    setTesting(true);
    setProblem(null);
    const result = await testPlanKey(id, draft);
    setTesting(false);
    if (!result.ok) {
      setProblem(result.message);
      return;
    }
    await setAiPlans({ keys: { ...aiPlans.keys, [id]: draft.trim() }, active: id });
    setDraft('');
    playGoalComplete();
  };

  const disconnect = (id: AiPlanId) =>
    Alert.alert(`Disconnect ${AI_PLANS[id].name}?`, 'The key is deleted from this phone. Your subscription isn’t affected.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: () => {
          const { [id]: _removed, ...keys } = aiPlans.keys;
          void setAiPlans({ keys, active: aiPlans.active === id ? null : aiPlans.active });
        },
      },
    ]);

  const hasBackup = AI_PLAN_IDS.filter((id) => Boolean(aiPlans.keys[id])).length > 1;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Use your own AI plan</Text>
      <Text style={styles.text}>
        {aiPlans.active
          ? `Photos, typed meals and Coach use your ${AI_PLANS[aiPlans.active].name}.${hasBackup ? ' If it runs out, your other plan takes over.' : ''} Voice notes still use Otterly Fit AI.`
          : 'Already have one of these? Connect it with your own key. The key stays on this phone.'}
      </Text>

      {AI_PLAN_IDS.map((id) => {
        const connected = Boolean(aiPlans.keys[id]);
        const active = aiPlans.active === id;
        const expanded = open === id;
        return (
          <View key={id} style={styles.plan}>
            <Pressable onPress={() => toggle(id)} style={styles.row} accessibilityRole="button" accessibilityState={{ expanded }}>
              <Text style={styles.name}>{AI_PLANS[id].name}</Text>
              {active ? <CheckIcon size={16} color={colors.protein} strokeWidth={2.6} /> : null}
              <Text style={[styles.state, active && styles.stateOn]}>{active ? 'In use' : connected ? 'Connected' : 'Connect'}</Text>
              <View style={expanded && styles.chevronOpen}>
                <ChevronRightIcon size={16} color={colors.inkMuted} />
              </View>
            </Pressable>

            {expanded && connected ? (
              <View style={styles.body}>
                {id === 'opencode_go' && usage.length > 0 ? (
                  <Text style={styles.text}>Used: {usage.map((meter) => `${meter.label} ${meter.percent}%`).join(' · ')}</Text>
                ) : null}
                <Pressable
                  onPress={() => {
                    playTap();
                    void setAiPlans({ ...aiPlans, active: active ? null : id });
                  }}
                  style={({ pressed }) => [styles.button, active && styles.buttonQuiet, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.buttonText, active && styles.buttonTextQuiet]}>
                    {active ? 'Go back to Otterly Fit AI' : `Use ${AI_PLANS[id].name}`}
                  </Text>
                </Pressable>
                <Pressable onPress={() => disconnect(id)} style={styles.link} accessibilityRole="button">
                  <Text style={styles.linkText}>Disconnect</Text>
                </Pressable>
              </View>
            ) : null}

            {expanded && !connected ? (
              <View style={styles.body}>
                {DETAILS[id].billing ? <Text style={styles.billing}>{DETAILS[id].billing}</Text> : null}
                {DETAILS[id].connectorNote ? <Text style={styles.text}>{DETAILS[id].connectorNote}</Text> : null}
                <Text style={styles.text}>{DETAILS[id].find}</Text>
                {DETAILS[id].linkUrl && DETAILS[id].linkLabel ? (
                  <Pressable
                    onPress={() => {
                      playTap();
                      void Linking.openURL(DETAILS[id].linkUrl as string);
                    }}
                    hitSlop={4}
                    style={({ pressed }) => [styles.keyLink, pressed && styles.pressed]}
                    accessibilityRole="link"
                  >
                    <Text style={styles.keyLinkText}>{DETAILS[id].linkLabel}</Text>
                  </Pressable>
                ) : null}
                <TextInput
                  value={draft}
                  onChangeText={(value) => {
                    setDraft(value);
                    setProblem(null);
                  }}
                  placeholder={DETAILS[id].placeholder}
                  placeholderTextColor={colors.inkMuted}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  // Stops iOS offering to make up a strong password here.
                  textContentType="oneTimeCode"
                  returnKeyType="done"
                  style={styles.input}
                  accessibilityLabel={`${AI_PLANS[id].name} key`}
                />
                {problem ? <Text style={styles.problem}>{problem}</Text> : null}
                <Text style={styles.small}>{DETAILS[id].shares}</Text>
                <Pressable
                  onPress={() => void connect(id)}
                  disabled={testing || !draft.trim()}
                  style={({ pressed }) => [styles.button, !draft.trim() && styles.buttonOff, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  {testing ? <ActivityIndicator color={colors.inkInverse} /> : <Text style={styles.buttonText}>Agree and connect</Text>}
                </Pressable>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary, ...tabularNums },
  billing: { fontSize: 13, lineHeight: 19, fontWeight: '600', color: colors.ink },
  keyLink: { alignSelf: 'flex-start', paddingVertical: 2 },
  keyLinkText: { fontSize: 14, fontWeight: '600', color: colors.primaryDark, textDecorationLine: 'underline' },
  small: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  plan: { borderTopWidth: 1, borderTopColor: colors.divider },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
  state: { fontSize: 14, fontWeight: '600', color: colors.primaryDark },
  stateOn: { color: colors.protein },
  chevronOpen: { transform: [{ rotate: '90deg' }] },
  body: { gap: spacing.md, paddingBottom: spacing.md },
  input: { minHeight: 48, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.background, paddingHorizontal: spacing.lg, fontSize: 15, color: colors.ink },
  problem: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.danger },
  button: { minHeight: 48, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  buttonOff: { opacity: 0.4 },
  buttonQuiet: { backgroundColor: colors.surfaceSubtle },
  buttonText: { fontSize: 15, fontWeight: '700', color: colors.inkInverse },
  buttonTextQuiet: { color: colors.ink },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.danger },
  pressed: { opacity: 0.7 },
});
