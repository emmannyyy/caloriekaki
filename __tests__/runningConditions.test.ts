import { describe, expect, test } from '@jest/globals';
import {
  evaluateConditionsVerdict,
  parseDataGovConditions,
  type DataGovPayloads,
} from '../src/features/running/engine/conditions';
import type { LatLng } from '../src/features/running/types';

const MARINA_BAY: LatLng = { lat: 1.2834, lng: 103.8607 };
const WOODLANDS: LatLng = { lat: 1.436, lng: 103.786 };

// 2026-12-22T14:00:00+08:00 (2 pm SGT)
const TWO_PM_SGT = Date.parse('2026-12-22T06:00:00Z');
// 2026-12-22T20:00:00+08:00 (8 pm SGT)
const EIGHT_PM_SGT = Date.parse('2026-12-22T12:00:00Z');

function samplePayloads(overrides?: {
  forecastCentral?: string;
  forecastWoodlands?: string;
  rainCentral?: number;
  wbgtCentral?: string;
  psiCentral?: number;
  psiNorth?: number;
  uv?: number;
}): DataGovPayloads {
  return {
    twoHrForecast: {
      code: 0,
      data: {
        area_metadata: [
          { name: 'Marina South', label_location: { latitude: 1.276, longitude: 103.863 } },
          { name: 'Woodlands', label_location: { latitude: 1.438, longitude: 103.789 } },
        ],
        items: [
          {
            forecasts: [
              { area: 'Marina South', forecast: overrides?.forecastCentral ?? 'Partly Cloudy' },
              { area: 'Woodlands', forecast: overrides?.forecastWoodlands ?? 'Light Showers' },
            ],
          },
        ],
      },
    },
    rainfall: {
      code: 0,
      data: {
        stations: [
          { id: 'S108', name: 'Marina Gardens Drive', location: { latitude: 1.2799, longitude: 103.8703 } },
          { id: 'S104', name: 'Woodlands Avenue 9', location: { latitude: 1.4438, longitude: 103.7854 } },
        ],
        readings: [
          {
            timestamp: '2026-12-22T14:00:00+08:00',
            data: [
              { stationId: 'S108', value: overrides?.rainCentral ?? 0 },
              { stationId: 'S104', value: 1.2 },
            ],
          },
        ],
      },
    },
    wbgt: {
      code: 0,
      data: {
        records: [
          {
            item: {
              readings: [
                {
                  station: { id: 'S124', name: 'Bayfront', townCenter: 'Marina South' },
                  location: { latitude: '1.281', longitude: '103.864' },
                  wbgt: overrides?.wbgtCentral ?? '28.5',
                  heatStress: 'Low',
                },
                {
                  station: { id: 'S125', name: 'Woodlands St 13', townCenter: 'Woodlands Stadium' },
                  location: { latitude: '1.4337', longitude: '103.7807' },
                  wbgt: '29.0',
                  heatStress: 'Low',
                },
              ],
            },
          },
        ],
      },
    },
    psi: {
      code: 0,
      data: {
        regionMetadata: [
          { name: 'central', labelLocation: { latitude: 1.357, longitude: 103.82 } },
          { name: 'north', labelLocation: { latitude: 1.418, longitude: 103.82 } },
        ],
        items: [
          {
            readings: {
              psi_twenty_four_hourly: {
                central: overrides?.psiCentral ?? 45,
                north: overrides?.psiNorth ?? 52,
              },
            },
          },
        ],
      },
    },
    uv: {
      code: 0,
      data: {
        records: [
          {
            index: [
              { hour: '2026-12-22T13:00:00+08:00', value: 3 },
              { hour: '2026-12-22T14:00:00+08:00', value: overrides?.uv ?? 4 },
            ],
          },
        ],
      },
    },
  };
}

describe('live Singapore weather parsing and verdict engine', () => {
  test('picks nearest forecast area, rainfall station, WBGT station and PSI region', () => {
    const central = parseDataGovConditions(samplePayloads(), MARINA_BAY, TWO_PM_SGT);
    expect(central.forecastArea).toBe('Marina South');
    expect(central.rainfallStation).toBe('Marina Gardens Drive');
    expect(central.wbgtStation).toBe('Marina South');
    expect(central.psiRegion).toBe('central');
    expect(central.uvIndex).toBe(4);
    expect(central.missingFeeds).toEqual([]);

    const north = parseDataGovConditions(samplePayloads(), WOODLANDS, TWO_PM_SGT);
    expect(north.forecastArea).toBe('Woodlands');
    expect(north.rainfallMm).toBe(1.2);
    expect(north.psiRegion).toBe('north');
    expect(north.psi).toBe(52);
  });

  test('returns Good to go in mild conditions', () => {
    const c = parseDataGovConditions(samplePayloads(), MARINA_BAY, EIGHT_PM_SGT);
    const v = evaluateConditionsVerdict(c, EIGHT_PM_SGT);
    expect(v.level).toBe('good');
    expect(v.headline).toBe('Good to go');
  });

  test('flags heavy rain and thundery showers as danger', () => {
    const heavy = parseDataGovConditions(samplePayloads({ rainCentral: 5.5 }), MARINA_BAY, TWO_PM_SGT);
    expect(evaluateConditionsVerdict(heavy, TWO_PM_SGT).level).toBe('danger');
    expect(evaluateConditionsVerdict(heavy, TWO_PM_SGT).headline).toMatch(/rain|thunderstorm/i);

    const thunder = parseDataGovConditions(
      samplePayloads({ forecastCentral: 'Thundery Showers' }),
      MARINA_BAY,
      TWO_PM_SGT,
    );
    expect(evaluateConditionsVerdict(thunder, TWO_PM_SGT).level).toBe('danger');
  });

  test('handles extreme WBGT differently during the day vs evening', () => {
    const hotDay = parseDataGovConditions(samplePayloads({ wbgtCentral: '33.6' }), MARINA_BAY, TWO_PM_SGT);
    const vDay = evaluateConditionsVerdict(hotDay, TWO_PM_SGT);
    expect(vDay.level).toBe('danger');
    expect(vDay.headline).toMatch(/wait until 6 pm/i);

    const hotNight = parseDataGovConditions(samplePayloads({ wbgtCentral: '33.2' }), MARINA_BAY, EIGHT_PM_SGT);
    const vNight = evaluateConditionsVerdict(hotNight, EIGHT_PM_SGT);
    expect(vNight.level).toBe('danger');
    expect(vNight.headline).toMatch(/rest or run indoors/i);
  });

  test('flags light rain, moderate heat, strong UV and haze tiers honestly', () => {
    const rain = parseDataGovConditions(samplePayloads({ rainCentral: 0.8 }), MARINA_BAY, TWO_PM_SGT);
    expect(evaluateConditionsVerdict(rain, TWO_PM_SGT).level).toBe('caution');

    const warm = parseDataGovConditions(samplePayloads({ wbgtCentral: '31.5' }), MARINA_BAY, TWO_PM_SGT);
    expect(evaluateConditionsVerdict(warm, TWO_PM_SGT).headline).toMatch(/better after 6 pm/i);

    const uv = parseDataGovConditions(samplePayloads({ uv: 10 }), MARINA_BAY, TWO_PM_SGT);
    expect(evaluateConditionsVerdict(uv, TWO_PM_SGT).headline).toMatch(/UV 10/);

    const modHaze = parseDataGovConditions(samplePayloads({ psiCentral: 120 }), MARINA_BAY, TWO_PM_SGT);
    expect(evaluateConditionsVerdict(modHaze, TWO_PM_SGT).level).toBe('caution');

    const badHaze = parseDataGovConditions(samplePayloads({ psiCentral: 185 }), MARINA_BAY, TWO_PM_SGT);
    expect(evaluateConditionsVerdict(badHaze, TWO_PM_SGT).level).toBe('danger');
    expect(evaluateConditionsVerdict(badHaze, TWO_PM_SGT).headline).toMatch(/PSI 185/);
  });

  test('handles missing feeds gracefully without throwing', () => {
    const empty = parseDataGovConditions({}, MARINA_BAY, TWO_PM_SGT);
    expect(empty.missingFeeds.length).toBe(5);
    const v = evaluateConditionsVerdict(empty, TWO_PM_SGT);
    expect(v.headline).toBe('Weather unavailable');
  });
});
