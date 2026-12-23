import type { LatLng, RunningRoute } from '../types';
import { distanceToPolylineMeters } from '../engine/polyline';
import rawViews from './routeViews.generated.json';

/**
 * What each route photo shows, with where it was taken when the photographer
 * recorded it on Wikimedia Commons. Photos without a usable location have no pin.
 */
const PHOTO_STOPS: Record<string, { name: string; at?: LatLng }> = {
  'marina-bay-loop-1': { name: 'Helix Bridge', at: { lat: 1.288748, lng: 103.860373 } },
  'marina-bay-loop-2': { name: 'Marina Bay Grandstand' },
  'bay-east-marina-barrage-1': { name: 'Gardens by the Bay East' },
  'bay-east-marina-barrage-2': { name: 'Gardens by the Bay East', at: { lat: 1.294019, lng: 103.867286 } },
  'kallang-basin-loop-1': { name: 'Tanjong Rhu, facing the Indoor Stadium' },
  'singapore-river-quays-1': { name: 'Anderson Bridge', at: { lat: 1.286683, lng: 103.852494 } },
  'singapore-river-quays-2': { name: 'Boat Quay and Elgin Bridge', at: { lat: 1.287739, lng: 103.8497 } },
  'botanic-gardens-loop-1': { name: 'Garden walkway', at: { lat: 1.314208, lng: 103.816357 } },
  'botanic-gardens-loop-2': { name: 'Garden walkway' },
  'macritchie-boardwalk-5k-1': { name: 'MacRitchie Reservoir' },
  'macritchie-boardwalk-5k-2': { name: 'Lornie Trail marker' },
  'macritchie-perimeter-loop-1': { name: 'MacRitchie Reservoir', at: { lat: 1.342189, lng: 103.835014 } },
  'macritchie-perimeter-loop-2': { name: 'MacRitchie Reservoir' },
  'southern-ridges-1': { name: 'Alexandra Arch', at: { lat: 1.279938, lng: 103.802261 } },
  'southern-ridges-2': { name: 'Henderson Waves', at: { lat: 1.27713, lng: 103.81436 } },
  'labrador-keppel-waterfront-1': { name: 'View from Bukit Chermin' },
  'sentosa-beach-promenade-1': { name: 'Sentosa beachfront', at: { lat: 1.255731, lng: 103.811665 } },
  'sentosa-beach-promenade-2': { name: 'Siloso Beach' },
  'bedok-reservoir-loop-1': { name: 'Bedok Reservoir' },
  'bedok-reservoir-loop-2': { name: 'North-eastern shore', at: { lat: 1.347444, lng: 103.926728 } },
  'east-coast-park-5k-1': { name: 'East Coast Park' },
  'east-coast-park-5k-2': { name: 'East Coast Park', at: { lat: 1.298407, lng: 103.908173 } },
  'east-coast-park-10k-1': { name: 'Bedok Jetty', at: { lat: 1.308333, lng: 103.940167 } },
  'east-coast-park-10k-2': { name: 'Anglers at Bedok Jetty' },
  'east-coast-marina-half-1': { name: 'Marina Barrage' },
  'pasir-ris-park-coastal-1': { name: 'Pasir Ris Park' },
  'pasir-ris-park-coastal-2': { name: 'Sunrise at Pasir Ris Park' },
  'changi-beach-boardwalk-1': { name: 'Changi Beach', at: { lat: 1.390056, lng: 103.995439 } },
  'changi-beach-boardwalk-2': { name: 'Changi Beach' },
  'serangoon-stadium-track-1': { name: 'Serangoon Stadium' },
  'punggol-waterway-promenade-1': { name: 'Punggol Waterway' },
  'punggol-waterway-promenade-2': { name: 'Punggol Waterway', at: { lat: 1.406516, lng: 103.90204 } },
  'coney-island-run-1': { name: 'Coney Island', at: { lat: 1.415564, lng: 103.915017 } },
  'coney-island-run-2': { name: 'Coney Island' },
  'rowers-bay-yishun-dam-1': { name: 'Lower Seletar Reservoir' },
  'rail-corridor-central-1': { name: 'Bukit Timah Railway Station, 2011' },
  'rail-corridor-central-2': { name: 'Bukit Timah Railway Station', at: { lat: 1.333994, lng: 103.781294 } },
  'jurong-lake-gardens-1': { name: 'Jurong Lake Gardens', at: { lat: 1.3411, lng: 103.723297 } },
  'west-coast-park-coastal-1': { name: 'West Coast Park' },
  'clementi-stadium-track-1': { name: 'Clementi Stadium' },
  'jurong-west-stadium-track-1': { name: 'Jurong West Stadium' },
};

export interface PhotoStop {
  photoId: string;
  name: string;
  at?: LatLng;
  /** Distance from the start along the route, when the photo has a location. */
  atKm?: number;
}

export function getPhotoStop(photoId: string, fallback: string, line: readonly LatLng[]): PhotoStop {
  const stop = PHOTO_STOPS[photoId];
  if (!stop) return { photoId, name: fallback };
  if (!stop.at) return { photoId, name: stop.name };
  return {
    photoId,
    name: stop.name,
    at: stop.at,
    atKm: Math.round(distanceToPolylineMeters(stop.at, line).alongM / 100) / 10,
  };
}

export interface StreetView {
  key: string;
  label: string;
  at: LatLng;
}

/**
 * Points along the route where Apple Look Around returned a street-level scene.
 * Checked by scripts/routes/07_check_look_around.swift.
 */
export function getStreetViews(route: RunningRoute): StreetView[] {
  const rows = (rawViews as Record<string, number[][]>)[route.id] ?? [];
  return rows.map(([metres, lat, lng]) => ({
    key: `${route.id}-${metres}`,
    label: metres < 60 ? 'Start' : `${(metres / 1000).toFixed(1)} km`,
    at: { lat, lng },
  }));
}
