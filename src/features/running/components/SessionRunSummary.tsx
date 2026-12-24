import React, { useEffect, useState } from 'react';
import type { WorkoutSession } from '../../../types';
import { useApp } from '../../../context/AppContext';
import { getOneShotLocation } from '../services/locationService';
import { useLocationAccess } from '../services/useLocationAccess';
import { listRunRecordings } from '../storage/runRecordings';
import type { RecordedRun } from '../types';
import { RunSummaryModal } from './RunSummaryModal';

/** The saved GPS recording behind a logged run, if this phone has one. */
export function useSessionRecording(session: WorkoutSession | null): { run: RecordedRun | null; all: RecordedRun[]; reload: () => void } {
  const [all, setAll] = useState<RecordedRun[]>([]);
  const reload = () => void listRunRecordings().then(setAll).catch(() => undefined);
  const isRun = Boolean(session?.runMetrics);
  useEffect(() => {
    if (isRun) reload();
  }, [isRun, session?.id]);
  return { run: all.find((r) => r.sessionId === session?.id) ?? null, all, reload };
}

/** The full run page, opened from anywhere a logged workout is shown. */
export function SessionRunSummary({
  run,
  all,
  onUpdated,
  onClose,
}: {
  run: RecordedRun;
  all: readonly RecordedRun[];
  onUpdated: () => void;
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
      onLocateMe={async () => ((await location.turnOn()) ? getOneShotLocation() : null)}
      onClose={onClose}
    />
  );
}
