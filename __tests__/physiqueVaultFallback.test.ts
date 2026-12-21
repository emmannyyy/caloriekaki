/// <reference types="jest" />
// No native mocks: proves the vault degrades to in-memory storage in Node.
import {
  addPhysiqueEntry,
  authenticateVault,
  listPhysiqueEntries,
  wipePhysiqueVault,
} from '../src/services/physiqueVault';

describe('physique vault Node fallback', () => {
  afterEach(async () => {
    await wipePhysiqueVault();
  });

  it('reports auth unavailable instead of throwing', async () => {
    const result = await authenticateVault();
    expect(result.authenticated).toBe(false);
    expect(result.method).toBe('unavailable');
  });

  it('stores and wipes entries in memory', async () => {
    const entry = await addPhysiqueEntry({ sourceUri: 'file:///tmp/a.png', angle: 'back' });
    expect(entry.localFilePath).toContain('physique_vault/');
    expect(entry.localFilePath.endsWith('.png')).toBe(true);
    expect(await listPhysiqueEntries()).toHaveLength(1);
    await wipePhysiqueVault();
    expect(await listPhysiqueEntries()).toEqual([]);
  });
});
