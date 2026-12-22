import { describe, expect, it, jest } from '@jest/globals';

jest.mock('../src/data/exerciseClipAssets', () => ({ exerciseClipAssets: {} }));

import { CLIP_IDS, clipIdFor } from '../src/data/exerciseClips';
import { EXERCISES } from '../src/data/exercises';

describe('exercise clips', () => {
  it('has a clip for every exercise', () => {
    expect(EXERCISES.filter((item) => !clipIdFor(item.id)).map((item) => item.id)).toEqual([]);
  });
  it('lists no clip that nothing uses, and no unknown exercise', () => {
    const used = new Set(EXERCISES.map((item) => clipIdFor(item.id)));
    expect(CLIP_IDS.filter((id) => !used.has(id))).toEqual([]);
  });
});
