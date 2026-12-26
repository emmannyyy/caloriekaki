import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { AiEngineError, analyzeMealStream, type AnalyzerConfig } from '../ai/analyzer';
import { holdCelebrations } from '../features/journey/hold';
import { DEFAULT_CONVEX_SITE_URL } from '../services/cloudSession';
import { deleteMealPhoto, keepMealPhoto } from '../services/mealPhotos';
import { notifyScansReady } from '../services/notifications';
import { planPick, splitForThem, type PhotoPick } from '../services/photoPicks';
import { createPhotoSaver } from '../services/photoSaver';
import { explainQueuedScan, NeedsTrialError, OfflineError } from '../services/scanErrors';
import type { NewScanJob, ScanJob } from '../services/scanQueue';
import { openScanQueue, photoPicks, rememberKeepSnapping, saveQueuedJobs, scanQueue } from '../services/scanQueueStore';
import { withShare } from '../services/sharing';
import { recalcDraft } from '../services/mealDraft';
import type { MealDraft } from '../types';
import { useApp } from './AppContext';

/** The scan sheet, while it is open: first refusal on photos arriving from the album. */
export interface PhotoTaker {
  /** Still where the photos were picked, and free to use them. */
  live: (pick: PhotoPick) => boolean;
  take: (uris: string[]) => void;
  /** These need the "same meal?" question. */
  asked: (id: string, pick: PhotoPick) => void;
  /** These are being counted in the background. */
  queued: (uris: string[], pick: PhotoPick) => void;
}

interface ScanQueueValue {
  keepSnapping: boolean;
  setKeepSnapping: (next: boolean) => void;
  /** Counts a meal in the background. Pass `running` to hand over a scan in progress. */
  queueScan: (input: NewScanJob, running?: Promise<MealDraft>) => void;
  /** Opens the album. The photos go to the scan sheet they were picked from, or to Today if it has gone. */
  pickPhotos: (request: Omit<PhotoPick, 'id' | 'state'> & { limit: number }) => string;
  setPhotoTaker: (taker: PhotoTaker | null) => void;
  /** The scan sheet closed, so the album isn't covering anything any more. */
  letGoOfAlbum: () => void;
  answerSameMeal: (id: string, answer: 'one' | 'separate') => void;
  /** Takes several photos off the list to count them on screen as one meal. */
  takePhotos: (id: string) => string[];
  updateScan: (id: string, change: Pick<ScanJob, 'photoUris' | 'draft'>) => void;
  retryScan: (id: string) => void;
  /** Takes a job off the list. Keep the photo when the meal was logged with it. */
  removeScan: (id: string, options?: { keepPhotos?: boolean }) => void;
  /** Takes a job off the list, with a few seconds to change your mind. */
  discardScan: (id: string) => void;
  undoDiscard: () => void;
  /** The chance to undo is over, so its photos go too. */
  finishDiscard: () => void;
  startTrialAndScan: () => Promise<void>;
  /** Works out which AI to use, making a session for photos if needed. */
  resolveScanConfig: (hasPhotos: boolean, trialAccepted?: boolean) => Promise<AnalyzerConfig>;
}

const Context = createContext<ScanQueueValue | null>(null);
const DiscardedContext = createContext<ScanJob | null>(null);

/**
 * Something about the queue, re-rendering only when that changes. Return a
 * plain value or something already in the list, never a new array.
 */
export function useScanJobs<T>(select: (jobs: ScanJob[]) => T): T {
  return useSyncExternalStore(scanQueue.subscribe, () => select(scanQueue.getJobs()));
}

export const allJobs = (jobs: ScanJob[]): ScanJob[] => jobs;
export const countingJobs = (jobs: ScanJob[]): number =>
  jobs.filter((job) => job.status === 'waiting' || job.status === 'working').length;

export const usePhotoPicks = (): PhotoPick[] => useSyncExternalStore(photoPicks.subscribe, photoPicks.getPicks);

/** The job just discarded, while it can still come back. */
export const useDiscardedScan = (): ScanJob | null => useContext(DiscardedContext);

/**
 * `quality: 1` and the current format make iOS copy the file. Anything else
 * makes it decode and write every JPEG and PNG again at full size, which
 * `imagePrep` and `mealPhotos` then shrink anyway.
 */
async function openAlbum(limit: number): Promise<string[] | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 1,
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
  });
  return res.canceled ? null : res.assets.map((asset) => asset.uri).filter(Boolean);
}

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

  useEffect(() => {
    const saveNext = createPhotoSaver({ queue: scanQueue, keep: keepMealPhoto, drop: deleteMealPhoto });
    saveNext();
    return scanQueue.subscribe(saveNext);
  }, []);

  const queueScan = useCallback((input: NewScanJob, running?: Promise<MealDraft>) => {
    scanQueue.add({ ...input, saving: input.photoUris.length > 0 }, running);
  }, []);

  const taker = useRef<PhotoTaker | null>(null);
  const setPhotoTaker = useCallback((next: PhotoTaker | null) => {
    taker.current = next;
  }, []);

  /** Lets go of the screens the album was covering. */
  const albums = useRef(new Set<() => void>()).current;
  const letGoOfAlbum = useCallback(() => {
    for (const release of albums) release();
    albums.clear();
  }, [albums]);

  useEffect(() => {
    photoPicks.setDeps({
      open: async (limit) => {
        const release = holdCelebrations();
        albums.add(release);
        try {
          return await openAlbum(limit);
        } finally {
          release();
          albums.delete(release);
        }
      },
      deliver: (uris, pick) => {
        const sheet = taker.current;
        const plan = planPick({ count: uris.length, place: pick.place, live: sheet?.live(pick) ?? false });
        const about = { dateKey: pick.dateKey, mealType: pick.mealType, saving: true };
        if (plan === 'add' || plan === 'scan') {
          sheet?.take(uris);
        } else if (plan === 'ask') {
          const [job] = scanQueue.addMany([{ ...about, photoUris: uris, ask: true }]);
          sheet?.asked(job.id, pick);
        } else {
          const splitUp = splitForThem(uris.length, pick.place);
          scanQueue.addMany(uris.map((uri) => ({ ...about, photoUris: [uri], splitUp })));
          sheet?.queued(uris, pick);
        }
      },
    });
  }, [albums]);

  const takePhotos = useCallback((id: string) => {
    const job = scanQueue.getJobs().find((entry) => entry.id === id);
    scanQueue.remove(id);
    return job?.photoUris ?? [];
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
      keepSnapping,
      setKeepSnapping: (next) => {
        setKeepSnappingState(next);
        rememberKeepSnapping(next);
      },
      queueScan,
      pickPhotos: (request) => photoPicks.pick(request),
      setPhotoTaker,
      letGoOfAlbum,
      answerSameMeal: (id, answer) => scanQueue.answer(id, answer),
      takePhotos,
      updateScan: (id, change) => scanQueue.update(id, { ...change, saving: true }),
      retryScan: (id) => scanQueue.retry(id),
      removeScan,
      discardScan,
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
    [
      keepSnapping,
      queueScan,
      setPhotoTaker,
      letGoOfAlbum,
      takePhotos,
      removeScan,
      discardScan,
      undoDiscard,
      finishDiscard,
      resolveScanConfig,
      saveSubscriptionPlan,
    ],
  );
  return (
    <Context.Provider value={value}>
      <DiscardedContext.Provider value={discarded}>{children}</DiscardedContext.Provider>
    </Context.Provider>
  );
}
