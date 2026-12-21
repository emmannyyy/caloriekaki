import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  BellIcon,
  CheckIcon,
  CodeIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  HeartIcon,
  KeyIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  TrashIcon,
} from '../components/AppIcons';
import { useApp } from '../context/AppContext';
import { buildAppleHealthPayload } from '../services/exportData';
import { testGeminiApiKey } from '../services/secureKeys';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { AiProviderMode, DailyGoals } from '../types';

type McpClientTab = 'claude' | 'cursor' | 'hermes';

const GOAL_PRESETS: Record<
  DailyGoals['goalMode'],
  { label: string; desc: string; kcal: number; protein: number; carbs: number; fat: number }
> = {
  cut: { label: 'Cut', desc: 'Lean deficit', kcal: 1750, protein: 145, carbs: 175, fat: 52 },
  maintain: { label: 'Maintain', desc: 'Steady energy', kcal: 2050, protein: 140, carbs: 225, fat: 65 },
  bulk: { label: 'Bulk', desc: 'Build muscle', kcal: 2550, protein: 165, carbs: 310, fat: 72 },
};

async function copyOrShareText(text: string, label: string): Promise<void> {
  try {
    const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } }).navigator;
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      Alert.alert('Copied', `${label} copied to clipboard.`);
      return;
    }
  } catch {
    // Fall back to Share sheet on native iOS
  }
  await Share.share({ message: text, title: label });
}

export function SettingsScreen() {
  const {
    providerState,
    goals,
    todaySummary,
    saveGoals,
    saveProviderSettings,
    generateMcpToken,
    exportDataJson,
    exportDataCsv,
    resetAllLocalData,
  } = useApp();

  const [selectedMode, setSelectedMode] = useState<AiProviderMode>(providerState.preferredMode);
  const [geminiInput, setGeminiInput] = useState(providerState.geminiKey);
  const [deepseekInput, setDeepseekInput] = useState(providerState.deepseekKey);
  const [supabaseUrlInput, setSupabaseUrlInput] = useState(providerState.supabaseUrl);
  const [supabaseAnonInput, setSupabaseAnonInput] = useState(providerState.supabaseAnonKey);
  const [showKey, setShowKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  // Goals state
  const [goalMode, setGoalMode] = useState<DailyGoals['goalMode']>(goals.goalMode);
  const [kcalInput, setKcalInput] = useState(String(Math.round(goals.caloriesKcal)));
  const [proteinInput, setProteinInput] = useState(String(Math.round(goals.proteinG)));
  const [carbsInput, setCarbsInput] = useState(String(Math.round(goals.carbsG)));
  const [fatInput, setFatInput] = useState(String(Math.round(goals.fatG)));
  const [savingGoals, setSavingGoals] = useState(false);

  // MCP config state
  const [mcpClient, setMcpClient] = useState<McpClientTab>('claude');
  const [healthPreviewOpen, setHealthPreviewOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState<'json' | 'csv' | null>(null);

  useEffect(() => {
    setSelectedMode(providerState.preferredMode);
    setGeminiInput(providerState.geminiKey);
    setDeepseekInput(providerState.deepseekKey);
    setSupabaseUrlInput(providerState.supabaseUrl);
    setSupabaseAnonInput(providerState.supabaseAnonKey);
  }, [providerState]);

  useEffect(() => {
    setGoalMode(goals.goalMode);
    setKcalInput(String(Math.round(goals.caloriesKcal)));
    setProteinInput(String(Math.round(goals.proteinG)));
    setCarbsInput(String(Math.round(goals.carbsG)));
    setFatInput(String(Math.round(goals.fatG)));
  }, [goals]);

  const activeToken = providerState.mcpToken || 'ck_live_GENERATE_TOKEN_ABOVE';

  const mcpSnippet = useMemo(() => {
    const endpoint = providerState.supabaseUrl
      ? `${providerState.supabaseUrl.replace(/\/$/, '')}/functions/v1/mcp-server`
      : 'https://<your-project>.supabase.co/functions/v1/mcp-server';

    if (mcpClient === 'hermes') {
      return JSON.stringify(
        {
          mcp_servers: {
            caloriekaki: {
              url: endpoint,
              headers: {
                Authorization: `Bearer ${activeToken}`,
              },
            },
          },
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        mcpServers: {
          caloriekaki: {
            url: endpoint,
            headers: {
              Authorization: `Bearer ${activeToken}`,
            },
          },
        },
      },
      null,
      2,
    );
  }, [mcpClient, activeToken, providerState.supabaseUrl]);

  const healthPreviewJson = useMemo(() => {
    const sampleMeal = todaySummary.meals[0];
    if (!sampleMeal) return '';
    return JSON.stringify(buildAppleHealthPayload(sampleMeal), null, 2);
  }, [todaySummary.meals]);

  const handleSelectEngine = async (mode: AiProviderMode) => {
    void Haptics.selectionAsync().catch(() => {});
    setSelectedMode(mode);
    setKeyStatus(null);
    await saveProviderSettings({ preferredMode: mode });
  };

  const handleSaveKeys = async () => {
    await saveProviderSettings({
      preferredMode: selectedMode,
      geminiKey: geminiInput,
      deepseekKey: deepseekInput,
      supabaseUrl: supabaseUrlInput,
      supabaseAnonKey: supabaseAnonInput,
    });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setKeyStatus({ ok: true, msg: 'Saved securely to iOS Keychain.' });
  };

  const handleTestKey = async () => {
    setTestingKey(true);
    setKeyStatus(null);
    try {
      if (selectedMode === 'gemini_byok') {
        const res = await testGeminiApiKey(geminiInput);
        if (res.valid) {
          await saveProviderSettings({ geminiKey: geminiInput, preferredMode: 'gemini_byok' });
          setKeyStatus({ ok: true, msg: 'Gemini key verified & saved to Keychain!' });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } else {
          setKeyStatus({ ok: false, msg: res.error || 'Gemini rejected this key.' });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
        }
      } else if (selectedMode === 'deepseek_byok') {
        const key = deepseekInput.trim();
        if (!key) {
          setKeyStatus({ ok: false, msg: 'Paste your DeepSeek API key first.' });
          return;
        }
        const response = await fetch('https://api.deepseek.com/models', {
          headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        });
        if (response.ok) {
          await saveProviderSettings({ deepseekKey: key, preferredMode: 'deepseek_byok' });
          setKeyStatus({ ok: true, msg: 'DeepSeek key verified & saved to Keychain!' });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } else {
          setKeyStatus({ ok: false, msg: `DeepSeek returned HTTP ${response.status}. Check key.` });
        }
      } else {
        setKeyStatus({ ok: true, msg: 'Offline SG Food DB needs no key — 2,782 items ready.' });
      }
    } catch (err) {
      setKeyStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Network error testing key.',
      });
    } finally {
      setTestingKey(false);
    }
  };

  const handleSaveGoals = async () => {
    setSavingGoals(true);
    try {
      const next: DailyGoals = {
        ...goals,
        goalMode,
        caloriesKcal: Math.max(800, Number.parseInt(kcalInput, 10) || goals.caloriesKcal),
        proteinG: Math.max(20, Number.parseInt(proteinInput, 10) || goals.proteinG),
        carbsG: Math.max(20, Number.parseInt(carbsInput, 10) || goals.carbsG),
        fatG: Math.max(15, Number.parseInt(fatInput, 10) || goals.fatG),
      };
      await saveGoals(next, { syncReminders: true });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert('Goals Updated', 'Daily targets and SGT meal reminders saved.');
    } finally {
      setSavingGoals(false);
    }
  };

  const handleToggleReminder = async (
    meal: 'breakfast' | 'lunch' | 'dinner',
    enabled: boolean,
  ) => {
    void Haptics.selectionAsync().catch(() => {});
    const next: DailyGoals = {
      ...goals,
      reminders: {
        ...goals.reminders,
        [meal]: { ...goals.reminders[meal], enabled },
      },
    };
    await saveGoals(next, { syncReminders: true });
  };

  const handleExport = async (kind: 'json' | 'csv') => {
    setExportBusy(kind);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      if (kind === 'json') {
        await exportDataJson();
      } else {
        await exportDataCsv();
      }
    } catch (err) {
      Alert.alert('Export failed', err instanceof Error ? err.message : 'Could not export file.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleResetData = () => {
    Alert.alert(
      'Reset all local data?',
      'This deletes your logged meals, habits, goals, and Keychain API keys from this device. Export JSON first if you want a backup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset Everything',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              await resetAllLocalData();
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
              Alert.alert('Cleared', 'All local CalorieKaki data has been reset.');
            })();
          },
        },
      ],
    );
  };

  const engines: Array<{ id: AiProviderMode; title: string; badge: string; desc: string }> = [
    {
      id: 'gemini_byok',
      title: 'Gemini Free Key',
      badge: 'Recommended',
      desc: 'Bring your free Google AI Studio key. Fast photo vision & tool calling.',
    },
    {
      id: 'deepseek_byok',
      title: 'DeepSeek Key',
      badge: 'BYOK',
      desc: 'Use your own DeepSeek API key for ultra-cheap text & meal breakdown.',
    },
    {
      id: 'openrouter_paid',
      title: 'Pro 10/day OpenRouter',
      badge: 'S$3.98/mo',
      desc: 'Hosted Supabase proxy with zero setup, cloud sync & daily quota.',
    },
    {
      id: 'local_heuristic',
      title: 'Offline SG DB',
      badge: 'Zero Key',
      desc: 'Instant offline heuristic over 2,782 HPB & SG chain items.',
    },
  ];

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Settings</Text>
          <Text style={styles.subtitle}>BYOK AI engine, goals, MCP agent access & exports</Text>
        </View>

        {/* 1. AI Engine & BYOK */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.primarySoft }]}>
              <KeyIcon size={17} color={colors.primaryDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>AI Engine & BYOK (Free Forever)</Text>
              <Text style={styles.cardSub}>Keys stay exclusively in your iOS Keychain</Text>
            </View>
          </View>

          <View style={styles.engineGrid}>
            {engines.map((engine) => {
              const active = selectedMode === engine.id;
              return (
                <Pressable
                  key={engine.id}
                  onPress={() => void handleSelectEngine(engine.id)}
                  style={[styles.engineTile, active && styles.engineTileActive]}
                >
                  <View style={styles.engineTileTop}>
                    <Text style={[styles.engineTitle, active && styles.engineTitleActive]}>
                      {engine.title}
                    </Text>
                    <View style={[styles.engineBadge, active && styles.engineBadgeActive]}>
                      <Text
                        style={[
                          styles.engineBadgeText,
                          active && styles.engineBadgeTextActive,
                        ]}
                      >
                        {engine.badge}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.engineDesc}>{engine.desc}</Text>
                </Pressable>
              );
            })}
          </View>

          {selectedMode === 'gemini_byok' && (
            <View style={styles.keyBox}>
              <Text style={styles.fieldLabel}>GOOGLE AI STUDIO API KEY</Text>
              <View style={styles.secretRow}>
                <TextInput
                  value={geminiInput}
                  onChangeText={setGeminiInput}
                  placeholder="AIzaSy..."
                  placeholderTextColor={colors.inkMuted}
                  secureTextEntry={!showKey}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable onPress={() => setShowKey((s) => !s)} style={styles.eyeBtn}>
                  <EyeIcon size={17} color={colors.inkSecondary} />
                </Pressable>
              </View>
              <View style={styles.keyActions}>
                <Pressable
                  onPress={() => void handleTestKey()}
                  disabled={testingKey}
                  style={[styles.primaryBtn, { flex: 1 }]}
                >
                  {testingKey ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <ShieldIcon size={15} color="#FFFFFF" />
                  )}
                  <Text style={styles.primaryBtnText}>
                    {testingKey ? 'Testing…' : 'Test Key'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleSaveKeys()}
                  style={[styles.secondaryBtn, { flex: 1 }]}
                >
                  <Text style={styles.secondaryBtnText}>Save Key</Text>
                </Pressable>
              </View>
              <Pressable
                onPress={() => void Linking.openURL('https://aistudio.google.com/apikey')}
                style={styles.guideLink}
              >
                <ExternalLinkIcon size={14} color={colors.primaryDark} />
                <Text style={styles.guideLinkText}>
                  Get a free Gemini key at aistudio.google.com (30 sec)
                </Text>
              </Pressable>
            </View>
          )}

          {selectedMode === 'deepseek_byok' && (
            <View style={styles.keyBox}>
              <Text style={styles.fieldLabel}>DEEPSEEK API KEY</Text>
              <View style={styles.secretRow}>
                <TextInput
                  value={deepseekInput}
                  onChangeText={setDeepseekInput}
                  placeholder="sk-..."
                  placeholderTextColor={colors.inkMuted}
                  secureTextEntry={!showKey}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.input, { flex: 1 }]}
                />
                <Pressable onPress={() => setShowKey((s) => !s)} style={styles.eyeBtn}>
                  <EyeIcon size={17} color={colors.inkSecondary} />
                </Pressable>
              </View>
              <View style={styles.keyActions}>
                <Pressable
                  onPress={() => void handleTestKey()}
                  disabled={testingKey}
                  style={[styles.primaryBtn, { flex: 1 }]}
                >
                  <Text style={styles.primaryBtnText}>
                    {testingKey ? 'Testing…' : 'Test Key'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleSaveKeys()}
                  style={[styles.secondaryBtn, { flex: 1 }]}
                >
                  <Text style={styles.secondaryBtnText}>Save Key</Text>
                </Pressable>
              </View>
            </View>
          )}

          {selectedMode === 'openrouter_paid' && (
            <View style={styles.keyBox}>
              <Text style={styles.fieldLabel}>SUPABASE PROXY URL (OPTIONAL OVERRIDE)</Text>
              <TextInput
                value={supabaseUrlInput}
                onChangeText={setSupabaseUrlInput}
                placeholder="https://<project>.supabase.co"
                placeholderTextColor={colors.inkMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>SUPABASE ANON KEY</Text>
              <TextInput
                value={supabaseAnonInput}
                onChangeText={setSupabaseAnonInput}
                placeholder="eyJ..."
                placeholderTextColor={colors.inkMuted}
                secureTextEntry={!showKey}
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
              <Pressable onPress={() => void handleSaveKeys()} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Save Proxy Settings</Text>
              </Pressable>
            </View>
          )}

          {keyStatus && (
            <View
              style={[
                styles.statusBanner,
                keyStatus.ok ? styles.statusOk : styles.statusErr,
              ]}
            >
              <Text style={[styles.statusText, { color: keyStatus.ok ? colors.protein : colors.danger }]}>
                {keyStatus.msg}
              </Text>
            </View>
          )}
        </View>

        {/* 2. Pro Tier Scaffold Comparison */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.carbsSoft }]}>
              <SparklesIcon size={17} color={colors.carbsDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>BYOK Free vs CalorieKaki Pro</Text>
              <Text style={styles.cardSub}>
                Current plan: {providerState.userTier === 'paid_pro' ? 'Pro' : 'BYOK Free Forever'}
              </Text>
            </View>
          </View>

          <View style={styles.compareRow}>
            <View style={styles.compareCol}>
              <Text style={styles.compareTier}>BYOK Free</Text>
              <Text style={styles.comparePrice}>S$0<Text style={styles.compareUnit}> / mo</Text></Text>
              <Text style={styles.compareItem}>• Unlimited scans on your key</Text>
              <Text style={styles.compareItem}>• 2,782 offline SG foods</Text>
              <Text style={styles.compareItem}>• Local SQLite & JSON/CSV export</Text>
              <Text style={styles.compareItem}>• Daily photo collage posters</Text>
            </View>
            <View style={[styles.compareCol, styles.compareColPro]}>
              <Text style={[styles.compareTier, { color: colors.primaryDark }]}>Pro</Text>
              <Text style={styles.comparePrice}>S$3.98<Text style={styles.compareUnit}> / mo</Text></Text>
              <Text style={styles.compareItem}>• 10 AI scans/day via OpenRouter</Text>
              <Text style={styles.compareItem}>• Zero API key setup needed</Text>
              <Text style={styles.compareItem}>• Cloud sync across devices</Text>
              <Text style={styles.compareItem}>• Hosted MCP endpoint 24/7</Text>
            </View>
          </View>
        </View>

        {/* 3. Goals & Meal Nudges */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.proteinSoft }]}>
              <BellIcon size={17} color={colors.protein} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Goals & SGT Meal Nudges</Text>
              <Text style={styles.cardSub}>Adjust daily targets & reminder schedule</Text>
            </View>
          </View>

          <View style={styles.presetRow}>
            {(['cut', 'maintain', 'bulk'] as const).map((gm) => {
              const p = GOAL_PRESETS[gm];
              const active = goalMode === gm;
              return (
                <Pressable
                  key={gm}
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => {});
                    setGoalMode(gm);
                    setKcalInput(String(p.kcal));
                    setProteinInput(String(p.protein));
                    setCarbsInput(String(p.carbs));
                    setFatInput(String(p.fat));
                  }}
                  style={[styles.goalChip, active && styles.goalChipActive]}
                >
                  <Text style={[styles.goalChipLabel, active && styles.goalChipLabelActive]}>
                    {p.label}
                  </Text>
                  <Text style={styles.goalChipSub}>{p.kcal} kcal</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.macroInputsGrid}>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>KCAL</Text>
              <TextInput value={kcalInput} onChangeText={setKcalInput} keyboardType="number-pad" style={styles.input} />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>PROTEIN (G)</Text>
              <TextInput value={proteinInput} onChangeText={setProteinInput} keyboardType="number-pad" style={styles.input} />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>CARBS (G)</Text>
              <TextInput value={carbsInput} onChangeText={setCarbsInput} keyboardType="number-pad" style={styles.input} />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>FAT (G)</Text>
              <TextInput value={fatInput} onChangeText={setFatInput} keyboardType="number-pad" style={styles.input} />
            </View>
          </View>

          <Pressable
            onPress={() => void handleSaveGoals()}
            disabled={savingGoals}
            style={styles.primaryBtn}
          >
            <CheckIcon size={16} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>{savingGoals ? 'Saving…' : 'Save Goals'}</Text>
          </Pressable>

          <View style={styles.divider} />

          {(['breakfast', 'lunch', 'dinner'] as const).map((mealKey) => {
            const cfg = goals.reminders[mealKey];
            const hh = String(cfg.hour).padStart(2, '0');
            const mm = String(cfg.minute).padStart(2, '0');
            const label =
              mealKey === 'breakfast' ? 'Breakfast' : mealKey === 'lunch' ? 'Lunch' : 'Dinner';
            return (
              <View key={mealKey} style={styles.switchRow}>
                <View>
                  <Text style={styles.switchTitle}>{label} Nudge</Text>
                  <Text style={styles.switchSub}>{hh}:{mm} SGT daily reminder</Text>
                </View>
                <Switch
                  value={cfg.enabled}
                  onValueChange={(v) => void handleToggleReminder(mealKey, v)}
                  trackColor={{ false: colors.borderStrong, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>
            );
          })}
        </View>

        {/* 4. Exposed MCP & Agent API */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.fatSoft }]}>
              <CodeIcon size={17} color={colors.fatDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Exposed MCP & Agent API</Text>
              <Text style={styles.cardSub}>Let Claude, Cursor, or Hermes log & query meals</Text>
            </View>
          </View>

          <View style={styles.tokenDisplay}>
            <Text style={styles.tokenValue} numberOfLines={1} selectable>
              {providerState.mcpToken || 'No token generated yet'}
            </Text>
            <View style={styles.tokenActions}>
              <Pressable
                onPress={() => {
                  void (async () => {
                    await generateMcpToken();
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
                  })();
                }}
                style={styles.smallBtn}
              >
                <RefreshIcon size={14} color={colors.ink} />
                <Text style={styles.smallBtnText}>
                  {providerState.mcpToken ? 'Rotate' : 'Generate'}
                </Text>
              </Pressable>
              {providerState.mcpToken ? (
                <Pressable
                  onPress={() => void copyOrShareText(providerState.mcpToken, 'MCP Token')}
                  style={styles.smallBtn}
                >
                  <CopyIcon size={14} color={colors.primaryDark} />
                  <Text style={[styles.smallBtnText, { color: colors.primaryDark }]}>Copy</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <View style={styles.mcpTabs}>
            {(['claude', 'cursor', 'hermes'] as const).map((client) => {
              const active = mcpClient === client;
              const name =
                client === 'claude' ? 'Claude Desktop' : client === 'cursor' ? 'Cursor' : 'Hermes';
              return (
                <Pressable
                  key={client}
                  onPress={() => setMcpClient(client)}
                  style={[styles.mcpTab, active && styles.mcpTabActive]}
                >
                  <Text style={[styles.mcpTabText, active && styles.mcpTabTextActive]}>{name}</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.codeBlock}>
            <Text style={styles.codeText} selectable>
              {mcpSnippet}
            </Text>
          </View>

          <Pressable
            onPress={() => void copyOrShareText(mcpSnippet, `CalorieKaki ${mcpClient} MCP config`)}
            style={styles.secondaryBtn}
          >
            <CopyIcon size={15} color={colors.ink} />
            <Text style={styles.secondaryBtnText}>Copy / Share MCP Config</Text>
          </Pressable>
        </View>

        {/* 5. Data Portability */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.surfaceSubtle }]}>
              <DownloadIcon size={17} color={colors.ink} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Data Portability</Text>
              <Text style={styles.cardSub}>You own 100% of your logs locally in SQLite</Text>
            </View>
          </View>

          <View style={styles.exportRow}>
            <Pressable
              onPress={() => void handleExport('json')}
              disabled={exportBusy !== null}
              style={[styles.secondaryBtn, { flex: 1 }]}
            >
              <DownloadIcon size={15} color={colors.ink} />
              <Text style={styles.secondaryBtnText}>
                {exportBusy === 'json' ? 'Exporting…' : 'Export JSON'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => void handleExport('csv')}
              disabled={exportBusy !== null}
              style={[styles.secondaryBtn, { flex: 1 }]}
            >
              <DownloadIcon size={15} color={colors.ink} />
              <Text style={styles.secondaryBtnText}>
                {exportBusy === 'csv' ? 'Exporting…' : 'Export CSV'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => setHealthPreviewOpen((v) => !v)}
            style={styles.healthRow}
          >
            <View style={styles.healthLeft}>
              <HeartIcon size={17} color={colors.danger} />
              <View>
                <Text style={styles.switchTitle}>Apple HealthKit Sync Preview</Text>
                <Text style={styles.switchSub}>
                  {healthPreviewOpen ? 'Tap to hide payload' : 'Tap to inspect HKQuantityType payload'}
                </Text>
              </View>
            </View>
          </Pressable>

          {healthPreviewOpen && (
            <View style={styles.codeBlock}>
              <Text style={styles.codeText} selectable>
                {healthPreviewJson ||
                  'Log at least one meal to preview the HealthKit DietaryEnergyConsumed & macros payload.'}
              </Text>
            </View>
          )}

          <Pressable onPress={handleResetData} style={styles.resetBtn}>
            <TrashIcon size={15} color={colors.danger} />
            <Text style={styles.resetBtnText}>Reset Local Data</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 118,
    gap: spacing.md,
  },
  header: {
    gap: 2,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: colors.ink,
  },
  subtitle: {
    fontSize: 13.5,
    color: colors.inkSecondary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  cardIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadText: {
    flex: 1,
    gap: 1,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
  },
  cardSub: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  engineGrid: {
    gap: spacing.sm,
  },
  engineTile: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: 4,
  },
  engineTileActive: {
    backgroundColor: colors.surfaceWarm,
    borderColor: colors.primary,
  },
  engineTileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  engineTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  engineTitleActive: {
    color: colors.primaryDark,
  },
  engineBadge: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  engineBadgeActive: {
    backgroundColor: colors.primarySoft,
  },
  engineBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  engineBadgeTextActive: {
    color: colors.primaryDark,
  },
  engineDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  keyBox: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkMuted,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  eyeBtn: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14.5,
    color: colors.ink,
    ...tabularNums,
  },
  keyActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 12,
    ...shadows.button,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
  },
  guideLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 2,
  },
  guideLinkText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  statusBanner: {
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderWidth: 1,
  },
  statusOk: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  statusErr: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  compareRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  compareCol: {
    flex: 1,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: 5,
  },
  compareColPro: {
    backgroundColor: colors.surfaceWarm,
    borderColor: colors.primaryBorder,
  },
  compareTier: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    color: colors.inkSecondary,
  },
  comparePrice: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
    marginBottom: 4,
    ...tabularNums,
  },
  compareUnit: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  compareItem: {
    fontSize: 12,
    lineHeight: 16.5,
    color: colors.inkSecondary,
  },
  presetRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  goalChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  goalChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  goalChipLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
  },
  goalChipLabelActive: {
    color: colors.primaryDark,
  },
  goalChipSub: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },
  macroInputsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  macroInputCell: {
    width: '48%',
    gap: 4,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  switchTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  switchSub: {
    fontSize: 12,
    color: colors.inkMuted,
    ...tabularNums,
  },
  tokenDisplay: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  tokenValue: {
    fontSize: 12.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: colors.ink,
  },
  tokenActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  mcpTabs: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: 3,
  },
  mcpTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.sm,
  },
  mcpTabActive: {
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  mcpTabText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  mcpTabTextActive: {
    color: colors.ink,
    fontWeight: '700',
  },
  codeBlock: {
    backgroundColor: '#1C1917',
    borderRadius: radii.md,
    padding: spacing.md,
  },
  codeText: {
    fontSize: 11,
    lineHeight: 16,
    color: '#F5EFE6',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  exportRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  healthRow: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  healthLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  resetBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.danger,
  },
});
