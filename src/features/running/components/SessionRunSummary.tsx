import React, { useEffect, useState } from 'react';
import type { WorkoutSession } from '../../../types';
import { useApp } from '../../../context/AppContext';
import { getOneShotLocation } from '../services/locationService';
import { useLocationAccess } from '../services/useLocationAccess';
import { listRunRecordings } from '../storage/runRecordings';
import type { RecordedRun } from '../types';
import { RunSummaryModal } from './RunSummaryModal';

/** The saved GPS recording behind a logged run, if this phone has one. */
export function useSessionRecording(session: WorkoutSession | null): { run: RecordedRun | null; all: RecordedRun[]; checked: boolean; reload: () => void } {
  const [all, setAll] = useState<RecordedRun[]>([]);
  const [loadedForId, setLoadedForId] = useState<string | null>(null);
  const isRun = Boolean(session?.runMetrics);
  const targetId = isRun ? session?.id ?? null : null;
  const reload = () => {
    void listRunRecordings()
      .then((list) => {
        setAll(list);
        if (targetId) setLoadedForId(targetId);
      })
      .catch(() => {
        if (targetId) setLoadedForId(targetId);
      });
  };
  useEffect(() => {
    if (!targetId) return;
    let active = true;
    void listRunRecordings()
      .then((list) => {
        if (!active) return;
        setAll(list);
        setLoadedForId(targetId);
      })
      .catch(() => {
        if (active) setLoadedForId(targetId);
      });
    return () => {
      active = false;
    };
  }, [targetId]);
  const checked = !targetId || loadedForId === targetId;
  return { run: all.find((r) => r.sessionId === session?.id) ?? null, all, checked, reload };
}

/** The full run page, opened from anywhere a logged workout is shown. */
export function SessionRunSummary({
  run,
  all,
  onUpdated,
  onDelete,
  onClose,
}: {
  run: RecordedRun;
  all: readonly RecordedRun[];
  onUpdated: () => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const location = useLocationAccess();
  const { recentWorkouts } = useApp();
  return (
    <RunSummaryModal
      recording={run}
      recentWorkouts={recentWorkouts}
      recordings={all}
      onUpdated={onUpdated}
      onDelete={onDelete}
      onLocateMe={async () => ((await location.turnOn()) ? getOneShotLocation() : null)}
      onClose={onClose}
    />
  );
}
