import { finalizeRun, pauseRun, type RunTrackerState } from './runTracker';
import type { FinishedRunResult, RecordedRun, RunTrack } from '../types';
import type { WorkoutSession } from '../../../types';
import { getSgtDateKey } from '../../../db/repository';

export interface FinishRunFlowDeps {
  state: RunTrackerState;
  userWeightKg: number;
  endedAtMs: number;
  stopLocation: () => Promise<void>;
  flushDraft: (pausedState: RunTrackerState) => Promise<void>;
  /** Hands the route and pauses to Apple Health's writer, which runs when the workout is saved. */
  stageTrack?: (sessionId: string, track: RunTrack) => void;
  saveWorkout: (session: WorkoutSession) => Promise<void>;
  saveRecording: (recording: RecordedRun) => Promise<void>;
  clearDraft: () => Promise<void>;
}

export interface FinishRunFlowResult {
  pausedState: RunTrackerState;
  result: FinishedRunResult;
}

/**
 * Safely finishes a run without ever losing data:
 * 1. Pauses state and persists the paused draft.
 * 2. Saves the normal WorkoutSession first (so throwing keeps the draft intact
 *    and avoids creating an orphan local recording).
 * 3. Saves the on-device RecordedRun (deduped by sessionId / id on retry).
 * 4. Clears the active draft ONLY after both writes succeed.
 */
export async function executeFinishRun(deps: FinishRunFlowDeps): Promise<FinishRunFlowResult> {
  const pausedState = deps.state.manualPaused
    ? deps.state
    : pauseRun(deps.state, deps.endedAtMs);

  await deps.stopLocation();
  await deps.flushDraft(pausedState);

  const result = finalizeRun(pausedState, {
    userWeightKg: deps.userWeightKg,
    // The day it began: a run can cross midnight, or be picked up again the next morning.
    dateKey: getSgtDateKey(new Date(pausedState.startedAtMs)),
    endedAtMs: deps.endedAtMs,
  });

  deps.stageTrack?.(result.session.id, result.track);
  await deps.saveWorkout(result.session);
  await deps.saveRecording(result.recording);
  await deps.clearDraft();

  return { pausedState, result };
}
