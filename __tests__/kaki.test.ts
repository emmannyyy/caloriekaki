import { describe, expect, it } from '@jest/globals';
import { buildAchievementBadge } from '../src/components/kaki/achievementBadge';
import { buildBadge, MILESTONE_DAYS } from '../src/components/kaki/badge';
import { buildFace, buildScene } from '../src/components/kaki/scene';
import { toSvg } from '../src/components/kaki/svg';
import type {
  KakiAccessory,
  KakiBackground,
  KakiMood,
  KakiOutfit,
  KakiPet,
  KakiPose,
  KakiStage,
  WeeklyVibe,
} from '../src/components/kaki/types';
import { BADGE_DEFS } from '../src/features/journey/badges';

const poses: KakiPose[] = ['idle', 'wave', 'cheer', 'lift', 'run', 'eat', 'think', 'sleep', 'float'];
const moods: KakiMood[] = ['happy', 'proud', 'focused', 'sleepy', 'worried', 'wow'];
const stages: KakiStage[] = ['pup', 'paddler', 'athlete', 'champion', 'legend'];
const outfits: (KakiOutfit | undefined)[] = [
  undefined,
  'headband',
  'cap',
  'shades',
  'towel',
  'apron',
  'medal',
  'hoodie',
  'cape',
  'crown',
  'singlet',
  'bucket_hat',
  'batik',
  'hawker_tee',
  'raincoat',
  'buddy_scarf',
  'captain_cap',
];
const accessories: KakiAccessory[] = ['kopi_cup', 'water_bottle', 'kettlebell', 'ezlink', 'boba', 'smartwatch'];
const pets: KakiPet[] = ['kingfisher', 'baby_otter', 'mynah', 'hornbill', 'community_cat', 'raft_pup'];
const backgrounds: KakiBackground[] = ['void_deck', 'hawker', 'ecp', 'mrt', 'bukit_timah', 'marina_bay'];
const vibes: WeeklyVibe[] = ['radiant', 'steady', 'cozy', 'rested'];

// toSvg throws when a drawing asks for a gradient or clip that does not exist.
const draw = (scene: ReturnType<typeof buildScene>, options = {}) => {
  const svg = toSvg(scene, { id: 'k', ...options });
  expect(svg).not.toMatch(/NaN|undefined|Infinity/);
  return svg;
};

describe('Kaki', () => {
  it('draws every pose, stage and outfit together, still, moving and locked', () => {
    for (const pose of poses) for (const stage of stages) for (const outfit of outfits) {
      const scene = buildScene({ pose, stage, outfit });
      const still = draw(scene);
      draw(scene, { at: 700 });
      expect(draw(scene, { flat: true }).length).toBeLessThan(still.length);
    }
  });

  it('draws every accessory, pet, Singapore background and weekly vibe cleanly', () => {
    for (const accessory of accessories) {
      draw(buildScene({ pose: 'idle', stage: 'athlete', accessory }));
      draw(buildScene({ pose: 'sleep', stage: 'athlete', accessory }));
    }
    for (const pet of pets) {
      draw(buildScene({ pose: 'wave', stage: 'athlete', pet }));
      draw(buildScene({ pose: 'wave', stage: 'athlete', pet }), { at: 700 });
    }
    for (const background of backgrounds) {
      const withBg = draw(buildScene({ pose: 'cheer', stage: 'athlete', background }));
      const flat = draw(buildScene({ pose: 'cheer', stage: 'athlete', background }), { flat: true });
      expect(flat.length).toBeLessThan(withBg.length);
    }
    for (const vibe of vibes) {
      draw(buildScene({ pose: 'idle', stage: 'athlete', vibe }));
    }
  });

  it('draws every mood on the body and as an avatar', () => {
    for (const mood of moods) for (const stage of stages) {
      draw(buildScene({ pose: 'idle', stage, mood }));
      draw(buildFace({ stage, mood }));
      draw(buildFace({ stage, mood, small: true }));
    }
  });

  it('draws every pose differently', () => {
    expect(new Set(poses.map((pose) => draw(buildScene({ pose, stage: 'athlete', mood: 'happy' })))).size).toBe(poses.length);
  });

  it('draws every milestone badge, earned and locked', () => {
    for (const days of MILESTONE_DAYS) expect(draw(buildBadge(days))).not.toBe(draw(buildBadge(days, true)));
  });

  it('draws every achievement badge, earned and locked', () => {
    for (const def of BADGE_DEFS) {
      expect(draw(buildAchievementBadge(def.id))).not.toBe(draw(buildAchievementBadge(def.id, true)));
    }
  });
});
