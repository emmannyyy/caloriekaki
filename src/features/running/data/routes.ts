import type { ImageSourcePropType } from 'react-native';
import { decodePolyline, haversineMeters, kmMarkersForRoute } from '../engine/polyline';
import type { LatLng, RouteFilters, RunningRoute } from '../types';
import { ROUTE_PHOTOS } from './routePhotos.generated';
import rawRoutes from './routes.generated.json';

export const ROUTES: readonly RunningRoute[] = rawRoutes as RunningRoute[];

const routeById = new Map<string, RunningRoute>(ROUTES.map((route) => [route.id, route]));
const coordsCache = new Map<string, LatLng[]>();
const kmMarkersCache = new Map<string, Array<{ km: number; coord: LatLng }>>();

export function getRouteById(id: string | undefined): RunningRoute | undefined {
  return id ? routeById.get(id) : undefined;
}

export function getRouteCoordinates(route: RunningRoute): LatLng[] {
  let cached = coordsCache.get(route.id);
  if (!cached) {
    cached = decodePolyline(route.encodedPolyline);
    coordsCache.set(route.id, cached);
  }
  return cached;
}

export function getRouteKmMarkers(route: RunningRoute): Array<{ km: number; coord: LatLng }> {
  let cached = kmMarkersCache.get(route.id);
  if (!cached) {
    cached = kmMarkersForRoute(getRouteCoordinates(route), route.laps ?? 1);
    kmMarkersCache.set(route.id, cached);
  }
  return cached;
}

export function getRoutePhotoSource(assetKey: string): ImageSourcePropType | null {
  return ROUTE_PHOTOS[assetKey] ?? null;
}

export interface RouteWithDistance {
  route: RunningRoute;
  distanceFromUserKm: number | null;
}

export function filterAndSortRoutes(
  routes: readonly RunningRoute[],
  filters: RouteFilters,
  userCoord: LatLng | null,
): RouteWithDistance[] {
  const filtered = routes.filter((route) => {
    if (filters.area !== 'all' && route.area !== filters.area) return false;

    if (filters.distance === 'under_4' && route.distanceKm >= 4) return false;
    if (filters.distance === '4_to_7' && (route.distanceKm < 4 || route.distanceKm > 7)) return false;
    if (filters.distance === '7_to_12' && (route.distanceKm < 7 || route.distanceKm > 12)) return false;
    if (filters.distance === '12_plus' && route.distanceKm < 12) return false;

    if (filters.surface !== 'all') {
      if (filters.surface === 'paved') {
        if (route.primarySurface !== 'paved' && route.primarySurface !== 'boardwalk') return false;
      } else if (route.primarySurface !== filters.surface) {
        return false;
      }
    }

    if (filters.carFreeOnly && route.suitability.carFreePct < 80) return false;
    if (filters.litOnly && !route.suitability.lighting.litAtNight) return false;

    return true;
  });

  const enriched: RouteWithDistance[] = filtered.map((route) => ({
    route,
    distanceFromUserKm: userCoord
      ? Math.round((haversineMeters(userCoord, route.start) / 1000) * 10) / 10
      : null,
  }));

  if (userCoord) {
    enriched.sort(
      (a, b) =>
        (a.distanceFromUserKm ?? Infinity) - (b.distanceFromUserKm ?? Infinity) ||
        a.route.distanceKm - b.route.distanceKm,
    );
  } else {
    // Best first look: scenic routes with a photo, in library order. Stadium tracks go last.
    const rank = (r: RunningRoute) => (r.kind === 'track' ? 2 : r.photos.length > 0 ? 0 : 1);
    enriched.sort((a, b) => rank(a.route) - rank(b.route));
  }

  return enriched;
}
