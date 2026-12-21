import {
  IPPT_PUSH_UP_TABLE,
  IPPT_RUN_TABLE,
  IPPT_SIT_UP_TABLE,
} from '../data/ipptTables';
import type { RepTableRow, RunTableRow } from '../data/ipptTables';
import type { IpptAward, IpptResult, IpptVocation } from '../types';

/* -------------------------------------------------------------------------- */
/*  Singapore MINDEF/SAF IPPT scoring engine (male standard, 14 age groups)   */
/* -------------------------------------------------------------------------- */

export const IPPT_AGE_GROUPS: ReadonlyArray<{
  group: number;
  minAge: number;
  maxAge: number;
  label: string;
}> = [
  { group: 1, minAge: 18, maxAge: 21, label: '18-21' },
  { group: 2, minAge: 22, maxAge: 24, label: '22-24' },
  { group: 3, minAge: 25, maxAge: 27, label: '25-27' },
  { group: 4, minAge: 28, maxAge: 30, label: '28-30' },
  { group: 5, minAge: 31, maxAge: 33, label: '31-33' },
  { group: 6, minAge: 34, maxAge: 36, label: '34-36' },
  { group: 7, minAge: 37, maxAge: 39, label: '37-39' },
  { group: 8, minAge: 40, maxAge: 42, label: '40-42' },
  { group: 9, minAge: 43, maxAge: 45, label: '43-45' },
  { group: 10, minAge: 46, maxAge: 48, label: '46-48' },
  { group: 11, minAge: 49, maxAge: 51, label: '49-51' },
  { group: 12, minAge: 52, maxAge: 54, label: '52-54' },
  { group: 13, minAge: 55, maxAge: 57, label: '55-57' },
  { group: 14, minAge: 58, maxAge: 60, label: '58-60' },
];

export const IPPT_MAX_POINTS = { pushUp: 25, sitUp: 25, run: 50, total: 100 } as const;

/** Award thresholds (total points). */
export const IPPT_THRESHOLDS = {
  gold: 85,
  goldCommandoDiverGuards: 90,
  silver: 75,
  passIncentive: 61,
  pass: 51,
} as const;

/** Cash incentive per award, in SGD. */
export const IPPT_CASH_AWARD_SGD: Record<IpptAward, number> = {
  Gold: 500,
  Silver: 300,
  'Pass (Incentive)': 200,
  Pass: 0,
  Fail: 0,
};

/**
 * Resolves the IPPT age group. Ages below 18 (pre-enlistees) are scored on Group 1
 * and ages above 60 on Group 14.
 */
export function getIpptAgeGroup(age: number): { group: number; label: string } {
  const whole = Math.floor(Number.isFinite(age) ? age : 18);
  const found = IPPT_AGE_GROUPS.find((g) => whole >= g.minAge && whole <= g.maxAge);
  if (found) return { group: found.group, label: found.label };
  return whole < 18
    ? { group: 1, label: IPPT_AGE_GROUPS[0].label }
    : { group: 14, label: IPPT_AGE_GROUPS[13].label };
}

function repPoints(table: readonly RepTableRow[], group: number, reps: number): number {
  const [minReps, pts] = table[group - 1];
  const r = Math.floor(reps);
  if (!Number.isFinite(r) || r < minReps) return 0;
  return pts[Math.min(r - minReps, pts.length - 1)];
}

function runTablePoints(table: readonly RunTableRow[], group: number, sec: number): number {
  const [fastest, pts] = table[group - 1];
  if (!Number.isFinite(sec) || sec <= 0) return 0;
  const idx = Math.max(0, Math.ceil((sec - fastest) / 10));
  return idx >= pts.length ? 0 : pts[idx];
}

export function pushUpPoints(age: number, reps: number): number {
  return repPoints(IPPT_PUSH_UP_TABLE, getIpptAgeGroup(age).group, reps);
}

export function sitUpPoints(age: number, reps: number): number {
  return repPoints(IPPT_SIT_UP_TABLE, getIpptAgeGroup(age).group, reps);
}

export function runPoints(age: number, runTimeSec: number): number {
  return runTablePoints(IPPT_RUN_TABLE, getIpptAgeGroup(age).group, runTimeSec);
}

/** Formats seconds as m:ss (e.g. 612 -> "10:12"). */
export function formatRunTime(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function getIpptAward(
  totalPts: number,
  vocation: IpptVocation = 'standard',
  hasZeroStation = false,
): IpptAward {
  if (hasZeroStation) return 'Fail';
  const gold =
    vocation === 'commando_diver_guards'
      ? IPPT_THRESHOLDS.goldCommandoDiverGuards
      : IPPT_THRESHOLDS.gold;
  if (totalPts >= gold) return 'Gold';
  if (totalPts >= IPPT_THRESHOLDS.silver) return 'Silver';
  if (totalPts >= IPPT_THRESHOLDS.passIncentive) return 'Pass (Incentive)';
  if (totalPts >= IPPT_THRESHOLDS.pass) return 'Pass';
  return 'Fail';
}

/* ------------------------------ next-tier tip ------------------------------ */

function minRepsForPoints(
  table: readonly RepTableRow[],
  group: number,
  currentReps: number,
  targetPts: number,
): number | null {
  const [minReps, pts] = table[group - 1];
  for (let i = 0; i < pts.length; i += 1) {
    const reps = minReps + i;
    if (reps > currentReps && pts[i] >= targetPts) return reps;
  }
  return null;
}

/** Slowest run time (seconds) that still scores >= targetPts, provided it beats the current time. */
function slowestRunForPoints(
  table: readonly RunTableRow[],
  group: number,
  currentSec: number,
  targetPts: number,
): number | null {
  const [fastest, pts] = table[group - 1];
  let best: number | null = null;
  for (let i = 0; i < pts.length; i += 1) {
    const sec = fastest + 10 * i;
    if (pts[i] >= targetPts && sec < currentSec) best = sec;
  }
  return best;
}

interface TipInput {
  group: number;
  vocation: IpptVocation;
  pushUps: number;
  sitUps: number;
  runTimeSec: number;
  pushUpPts: number;
  sitUpPts: number;
  runPts: number;
  totalPts: number;
}

function buildNextTierTip(t: TipInput): string {
  const { group, vocation, pushUps, sitUps, runTimeSec, pushUpPts, sitUpPts, runPts, totalPts } = t;
  const parts: string[] = [];

  // MINDEF rule: 0 pts in any station is an automatic Fail.
  const zeroStations: string[] = [];
  if (pushUpPts === 0) {
    zeroStations.push(
      `push-ups (do at least ${IPPT_PUSH_UP_TABLE[group - 1][0] + 1} reps to score a point)`,
    );
  }
  if (sitUpPts === 0) {
    zeroStations.push(
      `sit-ups (do at least ${IPPT_SIT_UP_TABLE[group - 1][0] + 1} reps to score a point)`,
    );
  }
  if (runPts === 0) {
    const [fastest, pts] = IPPT_RUN_TABLE[group - 1];
    const slowestScoring = fastest + 10 * (pts.length - 1);
    zeroStations.push(
      `the 2.4km run (finish faster than ${formatRunTime(slowestScoring)} to score a point)`,
    );
  }
  if (zeroStations.length > 0) {
    parts.push(
      `You scored 0 on ${zeroStations.join(' and ')}. Scoring 0 in any station is an automatic Fail, even with a high total.`,
    );
  }

  const goldPts =
    vocation === 'commando_diver_guards'
      ? IPPT_THRESHOLDS.goldCommandoDiverGuards
      : IPPT_THRESHOLDS.gold;
  const tiers: Array<{ award: IpptAward; minPts: number }> = [
    { award: 'Pass', minPts: IPPT_THRESHOLDS.pass },
    { award: 'Pass (Incentive)', minPts: IPPT_THRESHOLDS.passIncentive },
    { award: 'Silver', minPts: IPPT_THRESHOLDS.silver },
    { award: 'Gold', minPts: goldPts },
  ];
  const next = tiers.find((tier) => totalPts < tier.minPts);

  if (!next) {
    if (zeroStations.length === 0) {
      parts.push(
        totalPts >= IPPT_MAX_POINTS.total
          ? 'Perfect 100 - nothing left to chase. Maintain it!'
          : `Gold secured at ${totalPts} pts. ${IPPT_MAX_POINTS.total - totalPts} pts left to a perfect 100.`,
      );
    }
    return parts.join(' ');
  }

  const need = next.minPts - totalPts;
  const options: string[] = [];

  const runTarget = slowestRunForPoints(IPPT_RUN_TABLE, group, runTimeSec, runPts + need);
  if (runTarget !== null) {
    options.push(
      `run 2.4km in ${formatRunTime(runTarget)} (${Math.round(runTimeSec - runTarget)}s faster)`,
    );
  }
  const puTarget = minRepsForPoints(IPPT_PUSH_UP_TABLE, group, pushUps, pushUpPts + need);
  if (puTarget !== null) {
    options.push(`do ${puTarget} push-ups (+${puTarget - Math.floor(pushUps)})`);
  }
  const suTarget = minRepsForPoints(IPPT_SIT_UP_TABLE, group, sitUps, sitUpPts + need);
  if (suTarget !== null) {
    options.push(`do ${suTarget} sit-ups (+${suTarget - Math.floor(sitUps)})`);
  }

  const headline = `${need} more pt${need === 1 ? '' : 's'} to ${next.award} (${next.minPts}).`;
  parts.push(
    options.length > 0
      ? `${headline} Fastest single-station route: ${options.join(', or ')}.`
      : `${headline} No single station can cover it alone - split the gain across the run, push-ups and sit-ups.`,
  );
  return parts.join(' ');
}

/* --------------------------------- scoring --------------------------------- */

export function calculateIpptScore(input: {
  age: number;
  pushUps: number;
  sitUps: number;
  runTimeSec: number;
  vocation?: IpptVocation;
}): IpptResult {
  const vocation: IpptVocation = input.vocation ?? 'standard';
  const { group, label } = getIpptAgeGroup(input.age);

  const pushUpPts = repPoints(IPPT_PUSH_UP_TABLE, group, input.pushUps);
  const sitUpPts = repPoints(IPPT_SIT_UP_TABLE, group, input.sitUps);
  const runPts = runTablePoints(IPPT_RUN_TABLE, group, input.runTimeSec);
  const totalPts = pushUpPts + sitUpPts + runPts;
  const hasZeroStation = pushUpPts === 0 || sitUpPts === 0 || runPts === 0;
  const award = getIpptAward(totalPts, vocation, hasZeroStation);

  return {
    age: input.age,
    ageGroup: group,
    ageBracketLabel: label,
    vocation,
    pushUps: input.pushUps,
    sitUps: input.sitUps,
    runTimeSec: input.runTimeSec,
    pushUpPts,
    sitUpPts,
    runPts,
    totalPts,
    award,
    cashAwardSgd: IPPT_CASH_AWARD_SGD[award],
    nextTierTip: buildNextTierTip({
      group,
      vocation,
      pushUps: input.pushUps,
      sitUps: input.sitUps,
      runTimeSec: input.runTimeSec,
      pushUpPts,
      sitUpPts,
      runPts,
      totalPts,
    }),
  };
}

/* ---------------------------------- pacing --------------------------------- */

export interface RunLapSplit {
  lap: number;
  /** Cumulative distance at the end of this lap, in metres. */
  distanceM: number;
  lapSec: number;
  cumulativeSec: number;
  lapLabel: string;
  cumulativeLabel: string;
}

export interface Run2400Splits {
  targetRunSec: number;
  targetLabel: string;
  lap400Sec: number;
  lap400Label: string;
  paceSecPerKm: number;
  paceLabel: string; // "m:ss /km"
  laps: RunLapSplit[]; // 6 x 400m
}

/** Even-pace plan for the 2.4km run: 6 x 400m laps. */
export function get2400mSplits(targetRunSec: number): Run2400Splits {
  const target = Math.max(0, targetRunSec);
  const lap400Sec = target / 6;
  const paceSecPerKm = target / 2.4;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const laps: RunLapSplit[] = [];
  for (let i = 1; i <= 6; i += 1) {
    const cumulativeSec = lap400Sec * i;
    laps.push({
      lap: i,
      distanceM: 400 * i,
      lapSec: round1(lap400Sec),
      cumulativeSec: round1(cumulativeSec),
      lapLabel: formatRunTime(lap400Sec),
      cumulativeLabel: formatRunTime(cumulativeSec),
    });
  }
  return {
    targetRunSec: target,
    targetLabel: formatRunTime(target),
    lap400Sec: round1(lap400Sec),
    lap400Label: formatRunTime(lap400Sec),
    paceSecPerKm: round1(paceSecPerKm),
    paceLabel: `${formatRunTime(paceSecPerKm)} /km`,
    laps,
  };
}
