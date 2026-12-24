import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { AiEngineError, analyzeMealStream, type AnalyzerConfig } from '../ai/analyzer';
import { DEFAULT_CONVEX_SITE_URL } from '../services/cloudSession';
import { deleteMealPhoto, keepMealPhoto } from '../services/mealPhotos';
import { notifyScansReady } from '../services/notifications';
import { explainQueuedScan, NeedsTrialError, OfflineError } from '../services/scanErrors';
import type { NewScanJob, ScanJob } from '../services/scanQueue';
import { openScanQueue, rememberKeepSnapping, saveQueuedJobs, scanQueue } from '../services/scanQueueStore';
import { withShare } from '../services/sharing';
import { recalcDraft } from '../services/mealDraft';
import type { MealDraft } from '../types';
import { useApp } from './AppContext';

interface ScanQueueValue {
  jobs: ScanJob[];
  keepSnapping: boolean;
  setKeepSnapping: (next: boolean) => void;
  /** Counts a meal in the background. Pass `running` to hand over a scan in progress. */
  queueScan: (input: NewScanJob, running?: Promise<MealDraft>) => void;
  retryScan: (id: string) => void;
  /** Takes a job off the list. Keep the photo when the meal was logged with it. */
  removeScan: (id: string, options?: { keepPhotos?: boolean }) => void;
  /** Takes a job off the list, with a few seconds to change your mind. */
  discardScan: (id: string) => void;
  /** The job just discarded, while it can still come back. */
  discarded: ScanJob | null;
  undoDiscard: () => void;
  /** The chance to undo is over, so its photos go too. */
  finishDiscard: () => void;
  startTrialAndScan: () => Promise<void>;
  /** Works out which AI to use, making a session for photos if needed. */
  resolveScanConfig: (hasPhotos: boolean, trialAccepted?: boolean) => Promise<AnalyzerConfig>;
}

const Context = createContext<ScanQueueValue | null>(null);

export function useScanQueue(): ScanQueueValue {
  const value = useContext(Context);
  if (!value) throw new Error('useScanQueue needs ScanQueueProvider');
  return value;
}

export function ScanQueueProvider({ children }: { children: React.ReactNode }) {
  const {
    isLoading,
    providerConfig,
    toolDeps,
    subscriptionPlan,
    saveSubscriptionPlan,
    ensureAndSyncCloudSession,
    recordProScanUsed,
    refreshCloudUsage,
    cloudUsage,
  } = useApp();
  const jobs = useSyncExternalStore(scanQueue.subscribe, scanQueue.getJobs);
  const [keepSnapping, setKeepSnappingState] = useState(false);

  const resolveScanConfig = useCallback(
    async (hasPhotos: boolean, trialAccepted = false): Promise<AnalyzerConfig> => {
      if (!hasPhotos || providerConfig.mode !== 'local_heuristic') return providerConfig;
      if (!trialAccepted && (subscriptionPlan === 'none' || subscriptionPlan === 'byok_dev')) throw new NeedsTrialError();
      const token = await ensureAndSyncCloudSession();
      if (!token) {
        throw new OfflineError('You seem to be offline. Type what you ate for now, or try the photo again later.');
      }
      return {
        mode: 'openrouter_paid',
        proxyUrl: `${DEFAULT_CONVEX_SITE_URL}/ai/analyze`,
        authToken: token,
        fastVisionMode: true,
      };
    },
    [ensureAndSyncCloudSession, providerConfig, subscriptionPlan],
  );

  useEffect(() => {
    if (isLoading) return;
    scanQueue.setDeps({
      save: (next) => {
        saveQueuedJobs(next);
        const busy = next.some((job) => job.status === 'waiting' || job.status === 'working');
        const ready = next.filter((job) => job.status === 'ready').length;
        if (!busy && ready > 0 && AppState.currentState !== 'active') void notifyScansReady(ready);
      },
      run: async (job) => {
        const hasPhotos = job.photoUris.length > 0;
        const config = await resolveScanConfig(hasPhotos);
        const draft = await analyzeMealStream(
          {
            text: job.text,
            mealType: job.mealType,
            ...(hasPhotos ? { scanId: job.scanId, imageUri: job.photoUris[0], imageUris: job.photoUris } : {}),
          },
          { requestTimeoutMs: 30_000, ...config },
          toolDeps,
          () => {},
        );
        if (config.mode === 'openrouter_paid') {
          void recordProScanUsed();
          void refreshCloudUsage();
        }
        if (draft.items.length === 0) throw new AiEngineError('No food found', { code: 'no_food_found' });
        return recalcDraft({ ...draft, items: draft.items.map((item) => withShare(item, 1)) });
      },
      explain: (error, job) =>
        explainQueuedScan(error, {
          hasPhotos: job.photoUris.length > 0,
          paid: cloudUsage?.tier === 'paid_pro',
          tries: job.tries,
        }),
    });
  }, [isLoading, resolveScanConfig, toolDeps, recordProScanUsed, refreshCloudUsage, cloudUsage?.tier]);

  useEffect(() => {
    if (isLoading) return;
    void openScanQueue().then(setKeepSnappingState);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') scanQueue.wake();
    });
    return () => sub.remove();
  }, [isLoading]);

  // A new key or plan may lift the limit that stopped these.
  const mode = providerConfig.mode;
  const paid = cloudUsage?.tier === 'paid_pro';
  useEffect(() => {
    if (!isLoading) scanQueue.wake();
  }, [isLoading, mode, paid]);

  const queueScan = useCallback((input: NewScanJob, running?: Promise<MealDraft>) => {
    const job = scanQueue.add(input, running);
    // Camera files can vanish, so keep a copy for later. The scan itself needn't wait for it.
    void Promise.all(job.photoUris.map((uri, i) => keepMealPhoto(uri, `${job.id}_${i}`))).then((kept) =>
      scanQueue.setPhotos(job.id, kept.map((uri, i) => uri ?? job.photoUris[i])),
    );
  }, []);

  const removeScan = useCallback((id: string, { keepPhotos = false }: { keepPhotos?: boolean } = {}) => {
    const job = scanQueue.getJobs().find((entry) => entry.id === id);
    scanQueue.remove(id);
    if (job && !keepPhotos) for (const uri of job.photoUris) void deleteMealPhoto(uri);
  }, []);

  const discardedRef = useRef<{ job: ScanJob; index: number } | null>(null);
  const [discarded, setDiscarded] = useState<ScanJob | null>(null);

  const finishDiscard = useCallback(() => {
    const last = discardedRef.current;
    discardedRef.current = null;
    setDiscarded(null);
    if (last) for (const uri of last.job.photoUris) void deleteMealPhoto(uri);
  }, []);

  const discardScan = useCallback((id: string) => {
    const index = scanQueue.getJobs().findIndex((entry) => entry.id === id);
    if (index < 0) return;
    const job = scanQueue.getJobs()[index];
    finishDiscard();
    discardedRef.current = { job, index };
    setDiscarded(job);
    scanQueue.remove(id);
  }, [finishDiscard]);

  const undoDiscard = useCallback(() => {
    const last = discardedRef.current;
    discardedRef.current = null;
    setDiscarded(null);
    if (last) scanQueue.putBack(last.job, last.index);
  }, []);

  const value = useMemo<ScanQueueValue>(
    () => ({
      jobs,
      keepSnapping,
      setKeepSnapping: (next) => {
        setKeepSnappingState(next);
        rememberKeepSnapping(next);
      },
      queueScan,
      retryScan: (id) => scanQueue.retry(id),
      removeScan,
      discardScan,
      discarded,
      undoDiscard,
      finishDiscard,
      startTrialAndScan: async () => {
        await saveSubscriptionPlan('trial');
        // Next tick, once the queue has been given the new plan.
        setTimeout(() => {
          for (const job of scanQueue.getJobs()) if (job.problem?.needsTrial) scanQueue.retry(job.id);
        }, 0);
      },
      resolveScanConfig,
    }),
    [jobs, keepSnapping, queueScan, removeScan, discardScan, discarded, undoDiscard, finishDiscard, resolveScanConfig, saveSubscriptionPlan],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
