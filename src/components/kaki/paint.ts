import type { Def, Defs } from './core';

export const INK = '#24150D';
export const DARK = '#5C3620';
export const FUR = '#7A4B2E';
export const EDGE = '#43261A';
export const CREAM = '#F6E3C8';
export const ORANGE = '#E05224';
export const ORANGE_DARK = '#B83B14';
export const ORANGE_LIGHT = '#F58A4B';
export const GOLD = '#F4B63A';
export const BLUE = '#1D4ED8';
export const GREEN = '#16803C';

const v = (...stops: [number, string, number?][]): Def => ({ t: 'linear', a: { x1: 0, y1: 0, x2: 0, y2: 1 }, stops });
const h = (...stops: [number, string, number?][]): Def => ({ t: 'linear', a: { x1: 0, y1: 0, x2: 1, y2: 0 }, stops });
const diag = (...stops: [number, string, number?][]): Def => ({ t: 'linear', a: { x1: 0, y1: 0, x2: 1, y2: 1 }, stops });
const ball = (cx: number, cy: number, r: number, ...stops: [number, string, number?][]): Def => ({
  t: 'radial',
  a: { cx, cy, r, fx: cx, fy: cy },
  stops,
});

/** Light comes from the upper left, so every form is brighter there. */
export const paints: Defs = {
  fur: ball(0.34, 0.2, 0.86, [0, '#AE764C'], [0.42, '#875433'], [0.8, '#6E4128'], [1, '#573220']),
  limb: diag([0, '#A36B44'], [0.5, '#7F4E30'], [1, '#5E3823']),
  limbFar: diag([0, '#7A4A2E'], [1, '#4F2D1C']),
  paw: ball(0.35, 0.25, 0.85, [0, '#8A5838'], [0.55, '#653D26'], [1, '#472818']),
  tail: diag([0, '#90593A'], [0.5, '#714429'], [1, '#4E2D1C']),
  cream: ball(0.42, 0.22, 0.9, [0, '#FFF6E6'], [0.5, '#F8E6CC'], [0.85, '#EACCA4'], [1, '#DDB888']),
  belly: ball(0.4, 0.3, 0.85, [0, '#FFF3E0'], [0.55, '#F5E0C2'], [1, '#DDB98C']),
  ear: ball(0.5, 0.6, 0.6, [0, '#A5654C'], [1, '#55301F']),
  eye: ball(0.5, 0.95, 0.85, [0, '#B5652B'], [0.34, '#6E3818'], [0.66, '#2C180E'], [1, '#1B0E08']),
  nose: ball(0.4, 0.12, 0.95, [0, '#6B4A3C'], [0.35, '#35211A'], [1, '#1A0E09']),
  mouth: v([0, '#5A1717'], [1, '#8E2A22']),
  tongue: v([0, '#F08A74'], [1, '#E2684F']),
  blush: ball(0.5, 0.5, 0.5, [0, '#F0703C', 0.5], [1, '#F0703C', 0]),
  sheen: ball(0.5, 0.5, 0.5, [0, '#FFE0B8', 0.42], [1, '#FFE0B8', 0]),
  shade: v([0, '#2E170C', 0.4], [1, '#2E170C', 0]),
  under: ball(0.5, 0.5, 0.5, [0, '#6B3A1C', 0.62], [0.6, '#6B3A1C', 0.4], [1, '#6B3A1C', 0]),
  ground: ball(0.5, 0.5, 0.5, [0, '#3B2416', 0.3], [0.6, '#3B2416', 0.14], [1, '#3B2416', 0]),
  white: v([0, '#FFFFFF'], [1, '#E9E1D6']),
  bandShade: h([0, '#3B1D10', 0.18], [0.3, '#3B1D10', 0], [0.68, '#3B1D10', 0], [1, '#3B1D10', 0.32]),
  orange: diag([0, '#FF9254'], [0.45, '#EA5F2C'], [1, '#B83B14']),
  orangeDeep: diag([0, '#D24A1E'], [1, '#8E2A0C']),
  blue: diag([0, '#5B86FF'], [0.45, '#2A5BE0'], [1, '#163A9E']),
  blueDeep: diag([0, '#2348B4'], [1, '#10276B']),
  green: diag([0, '#3DAF67'], [0.5, '#1B8544'], [1, '#0E5C2B']),
  gold: diag([0, '#FFF0B0'], [0.3, '#FFCF57'], [0.62, '#EFA526'], [1, '#B86E12']),
  goldFlat: v([0, '#FFDC7C'], [1, '#E99A1E']),
  goldDeep: diag([0, '#C98018'], [1, '#8A4F0A']),
  steel: v([0, '#F2F4F7'], [0.45, '#AEB6C2'], [1, '#6C7482']),
  iron: diag([0, '#5B5F6B'], [0.5, '#363944'], [1, '#1F2129']),
  glass: diag([0, '#BFEAFF'], [0.5, '#58B4F0'], [1, '#2368C4']),
  lens: diag([0, '#FFB068'], [0.4, '#C2441B'], [1, '#2B1220']),
  china: h([0, '#FFFFFF'], [0.55, '#F7F3EC'], [1, '#CFC6B8']),
  bowl: h([0, '#F47A42'], [0.4, '#E05224'], [1, '#9E3110']),
  water: v([0, '#8FD8F7', 0.92], [0.5, '#4BA9E8', 0.92], [1, '#2B7FD0', 0]),
  waterBack: v([0, '#B9E8FB', 0.9], [1, '#6FC0EE', 0.25]),
  glow: ball(0.5, 0.5, 0.5, [0, '#FFC766', 0.62], [0.55, '#FFB04D', 0.24], [1, '#FFB04D', 0]),
  aura: ball(0.5, 0.5, 0.5, [0, '#FFE9A8', 0.95], [0.5, '#FFC247', 0.5], [0.8, '#FFC966', 0.18], [1, '#FFD88A', 0]),
  sun: { t: 'radial', a: { gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: 99, fx: 0, fy: 0 }, stops: [[0, '#FFD45E', 1], [0.72, '#FFC247', 0.85], [1, '#FFB347', 0]] },
  burst: { t: 'radial', a: { gradientUnits: 'userSpaceOnUse', cx: 0, cy: 0, r: 196, fx: 0, fy: 0 }, stops: [[0, '#FFD45E', 0.9], [0.62, '#FFC247', 0.7], [1, '#FFB347', 0]] },
  // Kaki World shop outfits, accessories, pets & Singapore backdrops
  olive: diag([0, '#7D9660'], [0.55, '#5E7445'], [1, '#445630']),
  oliveDeep: diag([0, '#4E6238'], [1, '#2C3B1F']),
  teal: diag([0, '#2DD4BF'], [0.5, '#0F766E'], [1, '#0B4F4A']),
  tealDeep: diag([0, '#0F766E'], [1, '#083B37']),
  yellow: diag([0, '#FDE047'], [0.5, '#FACC15'], [1, '#CA8A04']),
  yellowDeep: diag([0, '#EAB308'], [1, '#A16207']),
  batik: diag([0, '#0F766E'], [0.45, '#1D4ED8'], [1, '#1E3A8A']),
  nightSky: v([0, '#0F172A'], [0.55, '#1E293B'], [1, '#312E81']),
  sunsetSky: v([0, '#FDE68A'], [0.48, '#FDBA74'], [1, '#FB923C']),
  sea: v([0, '#38BDF8'], [0.55, '#0284C7'], [1, '#0369A1']),
  foliage: v([0, '#4ADE80'], [1, '#15803D']),
  hdbWall: v([0, '#FAF5EE'], [1, '#EDE3D5']),
  kingfisherBlue: diag([0, '#38BDF8'], [0.5, '#0284C7'], [1, '#1D4ED8']),
  pupFur: ball(0.36, 0.22, 0.86, [0, '#E3BC90'], [0.5, '#C4925F'], [1, '#97663D']),
  ginger: diag([0, '#FDBA74'], [0.5, '#EA8B44'], [1, '#C26128']),
  vibeRadiant: ball(0.5, 0.5, 0.5, [0, '#FFE484', 0.58], [0.6, '#FFC247', 0.2], [1, '#FFC247', 0]),
  vibeSteady: ball(0.5, 0.5, 0.5, [0, '#FFDFAA', 0.42], [0.65, '#F7B873', 0.14], [1, '#F7B873', 0]),
  vibeCozy: ball(0.5, 0.5, 0.5, [0, '#F6E8D6', 0.42], [0.7, '#E9D6C0', 0.12], [1, '#E9D6C0', 0]),
  vibeRested: ball(0.5, 0.5, 0.5, [0, '#DCE7FA', 0.42], [0.7, '#CBD8F2', 0.12], [1, '#CBD8F2', 0]),
};
