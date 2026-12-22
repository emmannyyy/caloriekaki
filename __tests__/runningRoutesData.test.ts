import { describe, expect, test } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { decodePolyline, haversineMeters, polylineLengthMeters } from '../src/features/running/engine/polyline';
import type { RouteArea, RunningRoute } from '../src/features/running/types';

const REPO_ROOT = path.resolve(__dirname, '..');
const ROUTES_JSON_PATH = path.join(REPO_ROOT, 'src/features/running/data/routes.generated.json');
const ASSETS_DIR = path.join(REPO_ROOT, 'assets/routes');

const REQUIRED_AREAS: RouteArea[] = ['central', 'east', 'west', 'north', 'south'];

const REQUIRED_LANDMARK_IDS = [
  'marina-bay-loop',
  'east-coast-park-5k',
  'macritchie-perimeter-loop',
  'bedok-reservoir-loop',
  'punggol-waterway-promenade',
  'rail-corridor-central',
  'bishan-amk-park-loop',
  'southern-ridges',
  'labrador-keppel-waterfront',
];

const ALLOWED_LICENCE_RE = /^(cc0|cc\s+by(-sa)?(\s+\d(\.\d)?)?|public\s+domain|pd[-\s]|pdm)/i;

function loadRoutes(): RunningRoute[] {
  const raw = fs.readFileSync(ROUTES_JSON_PATH, 'utf8');
  return JSON.parse(raw) as RunningRoute[];
}

describe('Singapore running route library', () => {
  const routes = loadRoutes();

  test('bundle sizes stay within budget', () => {
    const jsonBytes = fs.statSync(ROUTES_JSON_PATH).size;
    expect(jsonBytes).toBeLessThan(400 * 1024);

    if (fs.existsSync(ASSETS_DIR)) {
      const files = fs.readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.webp'));
      let totalBytes = 0;
      for (const file of files) {
        const bytes = fs.statSync(path.join(ASSETS_DIR, file)).size;
        totalBytes += bytes;
        expect({ file, bytes }).toEqual({
          file,
          bytes: expect.any(Number),
        });
        expect(bytes).toBeLessThanOrEqual(90 * 1024);
      }
      expect(totalBytes).toBeLessThan(5 * 1024 * 1024);
    }
  });

  test('covers at least 22 verified routes across all five areas from 2.4 km to 21 km', () => {
    expect(routes.length).toBeGreaterThanOrEqual(22);

    const ids = new Set(routes.map((r) => r.id));
    expect(ids.size).toBe(routes.length);

    for (const landmarkId of REQUIRED_LANDMARK_IDS) {
      expect(ids.has(landmarkId)).toBe(true);
    }

    const areas = new Set(routes.map((r) => r.area));
    for (const area of REQUIRED_AREAS) {
      expect(areas.has(area)).toBe(true);
    }

    const distances = routes.map((r) => r.distanceKm);
    expect(Math.min(...distances)).toBeLessThanOrEqual(2.5);
    expect(Math.max(...distances)).toBeGreaterThanOrEqual(20);

    const tracks = routes.filter((r) => r.kind === 'track');
    expect(tracks.length).toBeGreaterThanOrEqual(3);
  });

  test('every route geometry decodes cleanly, closes/mirrors accurately, stays inside Singapore, and has no jumps', () => {
    for (const route of routes) {
      const coords = decodePolyline(route.encodedPolyline);
      expect(coords.length).toBeGreaterThanOrEqual(10);

      if (route.kind === 'loop' || route.kind === 'track') {
        expect(haversineMeters(coords[0], coords[coords.length - 1])).toBeLessThan(2.0);
      } else if (route.kind === 'out_and_back') {
        expect(haversineMeters(coords[0], coords[coords.length - 1])).toBeLessThan(1.5);
        expect(coords[0]).toEqual(coords[coords.length - 1]);
      }

      for (const pt of coords) {
        expect(pt.lat).toBeGreaterThan(1.15);
        expect(pt.lat).toBeLessThan(1.50);
        expect(pt.lng).toBeGreaterThan(103.55);
        expect(pt.lng).toBeLessThan(104.10);
      }

      for (let i = 1; i < coords.length; i += 1) {
        const segM = haversineMeters(coords[i - 1], coords[i]);
        if (segM > 60) {
          throw new Error(`Route ${route.id} has a ${segM.toFixed(1)} m jump at index ${i}`);
        }
      }

      const laps = route.laps && route.laps > 1 ? route.laps : 1;
      const computedKm = (polylineLengthMeters(coords) * laps) / 1000;
      const diffPct = Math.abs(computedKm - route.distanceKm) / Math.max(0.1, route.distanceKm);
      if (diffPct > 0.015) {
        throw new Error(
          `Route ${route.id}: geometry length ${computedKm.toFixed(2)} km != stored ${route.distanceKm.toFixed(2)} km`,
        );
      }

      if (route.publishedDistanceKm && route.publishedDistanceKm > 0) {
        const pubDiffPct =
          Math.abs(route.distanceKm - route.publishedDistanceKm) / route.publishedDistanceKm;
        if (pubDiffPct > 0.03) {
          throw new Error(
            `Route ${route.id}: stored ${route.distanceKm} km differs from published ${route.publishedDistanceKm} km by ${(pubDiffPct * 100).toFixed(2)}%`,
          );
        }
      }
    }
  });

  test('suitability fields and elevation profiles use honest basis flags', () => {
    for (const route of routes) {
      const s = route.suitability;
      expect(['data', 'estimate']).toContain(s.carFreeBasis);
      expect(['data', 'estimate']).toContain(s.roadCrossingsBasis);
      expect(['data', 'estimate']).toContain(s.surfaceMix.basis);
      expect(['data', 'estimate']).toContain(s.lighting.basis);
      expect(['data', 'estimate']).toContain(s.shade.basis);
      expect(s.crowds.basis).toBe('estimate');
      expect(['data', 'estimate']).toContain(s.toiletsBasis);
      expect(['data', 'estimate']).toContain(s.waterBasis);
      expect(['data', 'estimate']).toContain(route.elevationBasis);

      expect(s.carFreePct).toBeGreaterThanOrEqual(0);
      expect(s.carFreePct).toBeLessThanOrEqual(100);
      const pathSum = s.carFreePct + (s.roadsidePct ?? 0) + (s.roadPct ?? 0);
      if (s.roadsidePct !== undefined || s.roadPct !== undefined) {
        expect(pathSum).toBe(100);
      }
      expect(s.roadCrossings).toBeGreaterThanOrEqual(0);

      const surfSum =
        s.surfaceMix.pavedPct +
        s.surfaceMix.trailPct +
        s.surfaceMix.trackPct +
        s.surfaceMix.boardwalkPct;
      expect(surfSum).toBeGreaterThanOrEqual(98);
      expect(surfSum).toBeLessThanOrEqual(102);

      // DSM elevation must always be flagged Estimate; 3-state display hides uncertain/flat climb & chart.
      expect(route.elevationBasis).toBe('estimate');
      const disp = route.elevationDisplay ?? (route.isFlat ? 'flat' : 'hilly');
      expect(['flat', 'hilly', 'unknown']).toContain(disp);
      if (disp === 'flat') {
        expect(route.isFlat).toBe(true);
        expect(route.elevationGainM).toBe(0);
        expect(route.elevationProfileM).toHaveLength(0);
      } else if (disp === 'unknown') {
        expect(route.isFlat).toBe(false);
        expect(route.elevationGainM).toBe(0);
        expect(route.elevationProfileM).toHaveLength(0);
      } else {
        expect(route.isFlat).toBe(false);
        expect(route.elevationGainM).toBeGreaterThan(0);
        expect(route.elevationGainM % 10).toBe(0);
        expect(route.elevationProfileM.length).toBeGreaterThanOrEqual(5);
      }
      expect(route.elevationGainM).toBeGreaterThanOrEqual(0);
      expect(route.nearestMrt.name.length).toBeGreaterThan(0);
      expect(route.nearestMrt.distanceM).toBeGreaterThanOrEqual(0);
      expect(route.description.length).toBeGreaterThan(10);
      expect(route.whoItSuits.length).toBeGreaterThan(5);
      expect(route.bestTimes.length).toBeGreaterThan(5);
    }
  });

  test('every bundled photo has a free licence, author, source link and exists 1-to-1 on disk', () => {
    const referencedFiles = new Set<string>();
    let totalPhotos = 0;
    for (const route of routes) {
      for (const photo of route.photos) {
        totalPhotos += 1;
        expect(photo.author.trim().length).toBeGreaterThan(0);
        expect(photo.licence).toMatch(ALLOWED_LICENCE_RE);
        expect(photo.licence).not.toMatch(/\b(nc|nd|fair\s*use|copyrighted)\b/i);
        expect(photo.sourceUrl).toMatch(/^https:\/\//);

        const fileName = `${photo.assetKey}.webp`;
        expect(referencedFiles.has(fileName)).toBe(false);
        referencedFiles.add(fileName);
        const webpPath = path.join(ASSETS_DIR, fileName);
        expect(fs.existsSync(webpPath)).toBe(true);
        const bytes = fs.statSync(webpPath).size;
        expect(bytes).toBeGreaterThan(1024);
        expect(bytes).toBeLessThanOrEqual(90 * 1024);
      }
    }
    const diskFiles = fs
      .readdirSync(ASSETS_DIR)
      .filter((name) => name.endsWith('.webp'))
      .sort();
    expect(diskFiles).toEqual([...referencedFiles].sort());
    expect(totalPhotos).toBeGreaterThanOrEqual(15);
  });
});
