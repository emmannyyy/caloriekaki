import { describe, expect, it } from '@jest/globals';
import { buildBadge, MILESTONE_DAYS } from '../src/components/kaki/badge';
import { buildFace, buildScene } from '../src/components/kaki/scene';
import { toSvg } from '../src/components/kaki/svg';
import type { KakiMood, KakiOutfit, KakiPose, KakiStage } from '../src/components/kaki/types';

const poses: KakiPose[] = ['idle', 'wave', 'cheer', 'lift', 'run', 'eat', 'think', 'sleep', 'float'];
const moods: KakiMood[] = ['happy', 'proud', 'focused', 'sleepy', 'worried', 'wow'];
const stages: KakiStage[] = ['pup', 'paddler', 'athlete', 'champion', 'legend'];
const outfits: (KakiOutfit | undefined)[] = [undefined, 'headband', 'cap', 'shades', 'towel', 'apron', 'medal', 'hoodie', 'cape', 'crown'];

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
});
