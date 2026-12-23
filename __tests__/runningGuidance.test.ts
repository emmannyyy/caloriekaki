/// <reference types="jest" />

import { getRouteCoordinates, getRouteKmMarkers, ROUTES } from '../src/features/running/data/routes';
import { getPhotoStop, getStreetViews } from '../src/features/running/data/routeStops';
import {
  bearingDegrees,
  compassWord,
  directionArrows,
  guideToStart,
  splitAtHairpins,
  thinKmMarkers,
  turnaroundPoint,
} from '../src/features/running/engine/guidance';
import { cameraForCoordinates, distanceToPolylineMeters } from '../src/features/running/engine/polyline';

jest.mock('../src/features/running/data/routePhotos.generated', () => ({ ROUTE_PHOTOS: {} }));

const marina = { lat: 1.28684, lng: 103.85443 };

describe('getting to the start', () => {
  test('says how far and which way', () => {
    const north = guideToStart({ lat: marina.lat - 0.003, lng: marina.lng }, marina);
    expect(north.where).toBe('330 m north of you');
    expect(north).toMatchObject({ atStart: false, walkable: true, direction: 'north' });
    expect(guideToStart(marina, marina).atStart).toBe(true);
    expect(guideToStart({ lat: 1.35, lng: 103.95 }, marina)).toMatchObject({ walkable: false, direction: 'south-west' });
  });

  test('compass wraps around north', () => {
    expect(compassWord(359)).toBe('north');
    expect(compassWord(23)).toBe('north-east');
    expect(bearingDegrees(marina, { lat: marina.lat, lng: marina.lng - 0.01 })).toBeCloseTo(270, 0);
  });
});

describe('route markings', () => {
  test('arrows follow the direction of travel, and only the way out on out-and-back routes', () => {
    const out = [marina, { lat: marina.lat, lng: marina.lng + 0.01 }, marina];
    const arrows = directionArrows({ kind: 'out_and_back' }, out, 4);
    expect(arrows).toHaveLength(4);
    for (const a of arrows) expect(a.bearing).toBeCloseTo(90, 0);
    expect(turnaroundPoint(out)!.lng).toBeCloseTo(marina.lng + 0.01, 5);
  });

  test('lines are cut where they double back, with nothing lost', () => {
    const far = { lat: marina.lat, lng: marina.lng + 0.01 };
    expect(splitAtHairpins([marina, far, marina])).toEqual([[marina, far], [far, marina]]);
    expect(splitAtHairpins([marina, far, { lat: marina.lat + 0.01, lng: far.lng }])).toHaveLength(1);
    expect(splitAtHairpins([])).toEqual([]);
  });

  test('km labels thin out on long routes', () => {
    const km = (n: number) => Array.from({ length: n }, (_, i) => ({ km: i + 1 }));
    expect(thinKmMarkers(km(5))).toHaveLength(5);
    expect(thinKmMarkers(km(10)).map((m) => m.km)).toEqual([2, 4, 6, 8, 10]);
    expect(thinKmMarkers(km(21)).map((m) => m.km)).toEqual([5, 10, 15, 20]);
  });

  test('every route has arrows, and its street views and photo pins sit on or beside it', () => {
    for (const route of ROUTES) {
      const line = getRouteCoordinates(route);
      expect(directionArrows(route, line).length).toBeGreaterThan(0);
      expect(thinKmMarkers(getRouteKmMarkers(route)).length).toBeLessThanOrEqual(7);
      for (const view of getStreetViews(route)) {
        expect(distanceToPolylineMeters(view.at, line).distanceM).toBeLessThan(15);
      }
      for (const photo of route.photos) {
        const stop = getPhotoStop(photo.id, photo.caption, line);
        if (stop.at) expect(distanceToPolylineMeters(stop.at, line).distanceM).toBeLessThan(200);
      }
    }
  });
});

test('camera fits the route inside tall and wide maps', () => {
  const line = getRouteCoordinates(ROUTES[0]);
  for (const view of [{ width: 390, height: 370 }, { width: 390, height: 600 }, { width: 700, height: 300 }]) {
    const cam = cameraForCoordinates(line, view);
    const pointsPerDegree = Math.min(view.width, view.height) / (360 / 2 ** cam.zoom);
    for (const p of line) {
      expect(Math.abs(p.lng - cam.longitude) * pointsPerDegree).toBeLessThan(view.width / 2);
      expect(Math.abs(p.lat - cam.latitude) * pointsPerDegree).toBeLessThan(view.height / 2);
    }
  }
});
