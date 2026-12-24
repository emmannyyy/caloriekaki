import type { WorkoutSession } from '../../types';

export type RouteArea = 'central' | 'east' | 'west' | 'north' | 'south';
export type RouteKind = 'loop' | 'out_and_back' | 'one_way' | 'track';
export type SurfaceKind = 'paved' | 'trail' | 'track' | 'boardwalk';
export type DataBasis = 'data' | 'estimate';
export type ElevationDisplay = 'flat' | 'hilly' | 'unknown';
export type MapStyleMode = 'standard' | 'satellite' | 'hybrid';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RoutePoi {
  lat: number;
  lng: number;
  name?: string;
  atKm?: number;
}

export interface RoutePhoto {
  id: string;
  assetKey: string;
  caption: string;
  author: string;
  licence: string;
  licenceUrl: string;
  sourceUrl: string;
}

export interface RouteSuitability {
  carFreePct: number;
  /** Share of the route on footways/pavements beside a motorized road. */
  roadsidePct?: number;
  /** Share of the route on streets or crossings. */
  roadPct?: number;
  carFreeBasis: DataBasis;
  roadCrossings: number;
  roadCrossingsBasis: DataBasis;
  surfaceMix: {
    pavedPct: number;
    trailPct: number;
    trackPct: number;
    boardwalkPct: number;
    basis: DataBasis;
    taggedPct: number;
  };
  lighting: {
    litAtNight: boolean;
    litPct: number | null;
    basis: DataBasis;
    note: string;
  };
  shade: {
    level: 'high' | 'moderate' | 'low';
    basis: DataBasis;
    note: string;
  };
  crowds: {
    level: 'quiet' | 'moderate' | 'busy';
    basis: 'estimate';
    note: string;
  };
  toiletsCount: number;
  toilets: RoutePoi[];
  toiletsBasis: DataBasis;
  waterCount: number;
  waterPoints: RoutePoi[];
  waterBasis: DataBasis;
}

export interface RunningRoute {
  id: string;
  name: string;
  area: RouteArea;
  kind: RouteKind;
  distanceKm: number;
  publishedDistanceKm?: number;
  publishedSource?: string;
  start: LatLng;
  finish: LatLng;
  startName: string;
  nearestMrt: {
    name: string;
    distanceM: number;
  };
  encodedPolyline: string;
  /** Number of laps of the encoded loop (e.g. 6 laps of a 400 m track = 2.4 km). */
  laps?: number;
  elevationGainM: number;
  elevationLossM: number;
  elevationProfileM: number[];
  elevationBasis: DataBasis;
  /** Controls climb label & chart: 'flat' -> "Mostly flat", 'hilly' -> "About +Xm", 'unknown' -> hidden. */
  elevationDisplay?: ElevationDisplay;
  /** True on flat waterfront, park or track routes where satellite DSM noise hides real grade. */
  isFlat?: boolean;
  primarySurface: SurfaceKind;
  suitability: RouteSuitability;
  description: string;
  whoItSuits: string;
  bestTimes: string;
  photos: RoutePhoto[];
  sources: string[];
}

export interface LiveConditions {
  fetchedAtMs: number;
  forecastArea?: string;
  forecastText?: string;
  rainfallMm?: number;
  rainfallStation?: string;
  wbgtC?: number;
  heatStress?: string;
  wbgtStation?: string;
  temperatureC?: number;
  humidityPct?: number;
  psiRegion?: string;
  psi?: number;
  uvIndex?: number;
  missingFeeds: string[];
}

export interface ConditionsVerdict {
  level: 'good' | 'caution' | 'danger';
  headline: string;
  detail: string;
  conditions: LiveConditions;
}

export interface RawGpsPoint {
  lat: number;
  lng: number;
  timestampMs: number;
  accuracyM?: number | null;
  altitudeM?: number | null;
  verticalAccuracyM?: number | null;
  speedMps?: number | null;
}

export interface AcceptedGpsPoint extends RawGpsPoint {
  cumulativeDistanceM: number;
}

export interface RunKmSplit {
  /** 1-based split number (e.g. 1, 2, 3...). */
  km: number;
  distanceM: number;
  durationSec: number;
  paceSecPerKm: number;
  partial?: boolean;
  /** Clock times of this split. Missing on runs saved before they were kept. */
  startedAtMs?: number;
  endedAtMs?: number;
}

export interface RunPause {
  startMs: number;
  endMs: number;
}

/** Fastest 1, 3 and 5 km inside a run, in seconds by the clock. */
export interface RunBests {
  k1?: number;
  k3?: number;
  k5?: number;
}

/** Heart rate all the way through a run. */
export interface HeartDetail {
  avg: number;
  bucketSec: number;
  /** One value per bucket from the start of the run, null where nothing was measured. */
  bpm: Array<number | null>;
  /** Share of the moving time that was measured, 0 to 1. */
  coverage: number;
  /** What the zones are a share of. Missing when neither a hard effort nor an age is known. */
  max?: { bpm: number; basis: 'workouts' | 'age' };
}

export interface RunHeart {
  highest: number;
  /** Missing when only a few readings came through: Garmin, for one, shares just a high and a low. */
  detail?: HeartDetail;
}

/** What a watch or phone saved to Apple Health during the run. Never leaves the phone. */
export interface RunBody {
  checkedAtMs: number;
  heart?: RunHeart;
  cadenceSpm?: number;
}

export interface RecordedRun {
  id: string;
  sessionId: string;
  routeId?: string;
  routeName?: string;
  dateKey: string;
  startedAt: string;
  endedAt: string;
  distanceKm: number;
  movingSec: number;
  elapsedSec: number;
  avgPaceSecPerKm: number;
  elevationGainM: number;
  /** Where the climb came from. Missing on older runs, whose climb was not smoothed. */
  climbBasis?: 'phone' | 'watch' | 'route';
  encodedPath: string;
  splits: RunKmSplit[];
  pauses?: RunPause[];
  bests?: RunBests;
  body?: RunBody;
}

/** Everything Apple Health needs about a finished run. Held in memory until it is written. */
export interface RunTrack {
  startMs: number;
  endMs: number;
  pauses: RunPause[];
  points: AcceptedGpsPoint[];
}

export interface FinishedRunResult {
  session: WorkoutSession;
  recording: RecordedRun;
  track: RunTrack;
}

export interface RouteFilters {
  distance: 'all' | 'under_4' | '4_to_7' | '7_to_12' | '12_plus';
  area: 'all' | RouteArea;
  surface: 'all' | 'paved' | 'trail' | 'track';
  carFreeOnly: boolean;
  litOnly: boolean;
}

export interface RunningHubProps {
  /** Recent workout sessions (used for route history matching and comparisons). */
  recentWorkouts?: WorkoutSession[];
  /** User body weight in kg for net active calorie estimation. */
  userWeightKg?: number;
  /** Called when a finished live run is saved. Must persist the normal WorkoutSession. */
  onSaveWorkout?: (session: WorkoutSession) => Promise<void>;
  /** Optional callback invoked right after a run is finished and saved. */
  onRunFinished?: (result: FinishedRunResult) => void;
  /** Optional callback when user taps a manual-log fallback link. */
  onRequestManualLog?: () => void;
  /** Bumped when another tab asks to open the recorder straight away. */
  autoStartRequest?: { seq: number; resume?: boolean } | null;
}
