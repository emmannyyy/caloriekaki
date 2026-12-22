import { describe, expect, it } from '@jest/globals';

import { CLIP_IDS, clipIdFor } from '../src/data/exerciseClips';
import { exerciseClipAssets } from '../src/data/exerciseClipAssets';
import { findExerciseId, GUIDE_ALIASES } from '../src/data/exerciseGuides';
import { EXERCISES } from '../src/data/exercises';

describe('exercise clips', () => {
  it('has a clip for every exercise', () => {
    expect(EXERCISES.filter((item) => !clipIdFor(item.id)).map((item) => item.id)).toEqual([]);
  });
  it('lists no clip that nothing uses, and no unknown exercise', () => {
    const used = new Set(EXERCISES.map((item) => clipIdFor(item.id)));
    expect(CLIP_IDS.filter((id) => !used.has(id))).toEqual([]);
  });
  it('has the files for every clip, and a clip for every HYROX and IPPT label', () => {
    expect(CLIP_IDS.filter((id) => !exerciseClipAssets[id])).toEqual([]);
    expect(Object.keys(GUIDE_ALIASES).filter((label) => !clipIdFor(findExerciseId(label)))).toEqual([]);
  });
});
