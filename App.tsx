import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BrandBowlMark,
  CheckCircleIcon,
  GridIcon,
  HomeIcon,
  PlusIcon,
  SettingsIcon,
} from './src/components/AppIcons';
import { AppProvider, useApp } from './src/context/AppContext';
import { CollageScreen } from './src/screens/CollageScreen';
import { HabitsScreen } from './src/screens/HabitsScreen';
import { OnboardingModal } from './src/screens/OnboardingModal';
import { ScanScreen } from './src/screens/ScanScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { TodayScreen, type ScanInitialMode } from './src/screens/TodayScreen';
import { colors, radii, shadows, spacing } from './src/theme/tokens';

type TabKey = 'today' | 'collage' | 'habits' | 'settings';

function TabBar({
  activeTab,
  onSelectTab,
  onPressScan,
}: {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  onPressScan: () => void;
}) {
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 10);

  const renderTab = (
    key: TabKey,
    label: string,
    icon: (color: string, active: boolean) => React.ReactNode,
  ) => {
    const active = activeTab === key;
    const tint = active ? colors.primaryDark : colors.inkMuted;
    return (
      <Pressable
        key={key}
        onPress={() => {
          void Haptics.selectionAsync().catch(() => {});
          onSelectTab(key);
        }}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={label}
        style={styles.tabItem}
      >
        {icon(tint, active)}
        <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={[styles.tabBarWrap, { paddingBottom: bottomOffset }]} pointerEvents="box-none">
      <View style={styles.tabBar}>
        {renderTab('today', 'Today', (c, a) => <HomeIcon size={21} color={c} strokeWidth={a ? 2.25 : 1.85} />)}
        {renderTab('collage', 'Collage', (c, a) => <GridIcon size={21} color={c} strokeWidth={a ? 2.25 : 1.85} />)}

        <View style={styles.scanSlot}>
          <Pressable
            onPress={() => {
              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
              onPressScan();
            }}
            accessibilityRole="button"
            accessibilityLabel="Scan or log a meal"
            style={({ pressed }) => [styles.scanFab, pressed && styles.scanFabPressed]}
          >
            <PlusIcon size={26} color="#FFFFFF" strokeWidth={2.6} />
          </Pressable>
        </View>

        {renderTab('habits', 'Habits', (c, a) => <CheckCircleIcon size={21} color={c} strokeWidth={a ? 2.25 : 1.85} />)}
        {renderTab('settings', 'Settings', (c, a) => <SettingsIcon size={21} color={c} strokeWidth={a ? 2.25 : 1.85} />)}
      </View>
    </View>
  );
}

function MainShell() {
  const { isLoading, hasOnboarded, completeOnboarding, loadSampleSgDay, todaySummary } = useApp();
  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [scanOpen, setScanOpen] = useState(false);
  const [scanMode, setScanMode] = useState<ScanInitialMode>('snap');

  const openScan = (mode: ScanInitialMode = 'snap') => {
    setScanMode(mode);
    setScanOpen(true);
  };

  useEffect(() => {
    const handleUrl = async (rawUrl: string | null | undefined) => {
      if (!rawUrl || !rawUrl.startsWith('caloriekaki://')) return;
      const cleaned = rawUrl.replace('caloriekaki://', '');
      const [routePart, queryPart = ''] = cleaned.split('?');
      const route = routePart.replace(/\/+$/, '').toLowerCase();
      const params = new URLSearchParams(queryPart);

      if (route !== 'onboarding') {
        await completeOnboarding();
      }
      if (params.get('demo') === '1' && todaySummary.meals.length === 0) {
        await loadSampleSgDay();
      }
      if (route === 'today' || route === 'collage' || route === 'habits' || route === 'settings') {
        setScanOpen(false);
        setActiveTab(route);
      } else if (route === 'scan') {
        const mode = (params.get('mode') as ScanInitialMode) || 'type';
        setScanMode(mode);
        setScanOpen(true);
      }
    };

    void Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => {
      void handleUrl(url);
    });
    return () => sub.remove();
  }, [completeOnboarding, loadSampleSgDay, todaySummary.meals.length]);

  if (isLoading) {
    return (
      <View style={styles.splash}>
        <BrandBowlMark size={52} />
        <Text style={styles.splashTitle}>CalorieKaki</Text>
        <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: spacing.sm }} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <StatusBar style="dark" />
      <View style={styles.content}>
        {activeTab === 'today' && <TodayScreen onOpenScan={openScan} />}
        {activeTab === 'collage' && <CollageScreen />}
        {activeTab === 'habits' && <HabitsScreen />}
        {activeTab === 'settings' && <SettingsScreen />}
      </View>

      <TabBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPressScan={() => openScan('snap')}
      />

      <ScanScreen
        visible={scanOpen}
        initialMode={scanMode}
        onClose={() => setScanOpen(false)}
        onSaved={() => {
          if (activeTab === 'settings' || activeTab === 'habits') {
            setActiveTab('today');
          }
        }}
      />

      <OnboardingModal visible={!hasOnboarded} />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <MainShell />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
  },
  splash: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  splashTitle: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
    color: colors.ink,
  },
  tabBarWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    ...shadows.elevated,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.inkMuted,
    letterSpacing: -0.05,
  },
  tabLabelActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  scanSlot: {
    width: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanFab: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -22,
    borderWidth: 4,
    borderColor: colors.background,
    ...shadows.button,
  },
  scanFabPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.94 }],
  },
});
