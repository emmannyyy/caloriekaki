import React, { useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useApp } from '../context/AppContext';
import { allJobs, usePhotoPicks, useScanJobs, useScanQueue } from '../context/ScanQueueContext';
import { useHoldCelebrations } from '../features/journey';
import { playLogSuccess } from '../services/feedback';
import { draftToMeal } from '../services/mealDraft';
import { photoPicks } from '../services/scanQueueStore';
import type { ScanJob } from '../services/scanQueue';
import type { MealLog } from '../types';
import { PendingScans } from './PendingScans';
import { UpgradeSheet } from './UpgradeSheet';

/**
 * `PendingScans` joined to the queue. It listens for changes itself, so a photo
 * moving along the queue redraws this card and not all of Today.
 */
export function CountingCard({
  dayName,
  onReview,
  onLogged,
  onShrink,
}: {
  dayName: (dateKey: string) => string;
  onReview: (job: ScanJob) => void;
  onLogged?: (meal: MealLog) => void;
  /** Rows just went away or changed, so something else is under the finger. */
  onShrink: () => void;
}) {
  const jobs = useScanJobs(allJobs);
  const picks = usePhotoPicks();
  const { retryScan, removeScan, discardScan, startTrialAndScan, answerSameMeal } = useScanQueue();
  const { saveMeal, todayDateKey, pro, providerConfig } = useApp();
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  useHoldCelebrations(upgradeOpen);

  /** When a tap last changed the rows. */
  const shrunkAt = useRef(0);
  const shrunk = () => {
    shrunkAt.current = Date.now();
    onShrink();
  };

  /** Logs finished scans as they are, at the time they were snapped. */
  const adding = useRef(new Set<string>()).current;
  const addScans = async (ready: ScanJob[]) => {
    let last: MealLog | null = null;
    for (const job of ready) {
      // A double tap must not log the same scan twice.
      if (!job.draft || job.draft.items.length === 0 || adding.has(job.id)) continue;
      adding.add(job.id);
      last = draftToMeal(job.draft, { photoUris: job.photoUris, dateKey: job.dateKey, loggedAt: job.createdAt });
      try {
        await saveMeal(last);
      } catch (error) {
        adding.delete(job.id);
        throw error;
      }
      shrunk();
      removeScan(job.id, { keepPhotos: true });
    }
    if (last && ready.length === 1) onLogged?.(last);
    else if (last) playLogSuccess();
  };

  /** An uncounted photo can't be got back, so ask first. */
  const confirmRemove = (stuck: ScanJob[]) => {
    const many = stuck.length > 1;
    const photo = stuck.some((job) => job.photoUris.length > 0);
    const what = photo ? (many ? `these ${stuck.length} photos` : 'this photo') : many ? 'these meals' : 'this meal';
    Alert.alert(`Remove ${what}?`, `${many ? 'They haven’t' : 'It hasn’t'} been counted yet.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => stuck.forEach((job) => removeScan(job.id)) },
    ]);
  };

  return (
    <>
      <PendingScans
        jobs={jobs}
        picks={picks}
        dayOf={(job) => (job.dateKey === todayDateKey ? null : dayName(job.dateKey))}
        onSameMeal={(job, answer) => {
          void Haptics.selectionAsync().catch(() => {});
          shrunk();
          answerSameMeal(job.id, answer);
        }}
        onPickAgain={(id) => photoPicks.again(id)}
        onRemovePick={(id) => photoPicks.dismiss(id)}
        onReview={onReview}
        onAdd={(job) => void addScans([job])}
        onAddAll={(ready) => void addScans(ready)}
        onRetry={(stuck) => stuck.forEach((job) => retryScan(job.id))}
        onRemove={confirmRemove}
        onDiscard={(job) => {
          // The next meal slides up under a finger double-tapping delete; that one wasn't meant.
          if (Date.now() - shrunkAt.current < 500) return;
          shrunk();
          void Haptics.selectionAsync().catch(() => {});
          discardScan(job.id);
        }}
        onStartTrial={() => void startTrialAndScan()}
        onUpgrade={pro.offers.length > 0 && providerConfig.mode !== 'own_plan' ? () => setUpgradeOpen(true) : undefined}
      />
      <UpgradeSheet
        visible={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        onBought={() => {
          for (const job of jobs) if (job.status === 'failed') retryScan(job.id);
        }}
      />
    </>
  );
}
