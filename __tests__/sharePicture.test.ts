/// <reference types="jest" />
const mockShare = jest.fn();
const mockPlatform = { OS: 'ios' };
jest.mock('react-native', () => ({
  Platform: mockPlatform,
  PixelRatio: { get: () => 3 },
  Share: { share: (...args: unknown[]) => mockShare(...args), sharedAction: 'sharedAction', dismissedAction: 'dismissedAction' },
}));
const mockShareAsync = jest.fn(async () => undefined);
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: () => mockShareAsync() }));
jest.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/', deleteAsync: async () => undefined, copyAsync: async () => undefined }));

import { reportsShares, sharePicture } from '../src/services/sharePicture';

describe('sharing a picture', () => {
  beforeEach(() => {
    mockPlatform.OS = 'ios';
    mockShare.mockReset();
  });
  afterEach(() => jest.useRealTimers());

  it('counts only what the iPhone says was shared', async () => {
    const onShared = jest.fn();
    mockShare.mockResolvedValueOnce({ action: 'dismissedAction' });
    await sharePicture('/tmp/a.png', 'Day.png', 'Share', onShared);
    expect(onShared).not.toHaveBeenCalled();
    mockShare.mockResolvedValueOnce({ action: 'sharedAction' });
    await sharePicture('/tmp/a.png', 'Day.png', 'Share', onShared);
    expect(onShared).toHaveBeenCalledTimes(1);
    expect(mockShare).toHaveBeenLastCalledWith({ url: 'file:///cache/Day.png' });
  });

  it('doesn’t leave the button busy when iOS never answers', async () => {
    jest.useFakeTimers();
    mockShare.mockReturnValueOnce(new Promise(() => undefined));
    const done = sharePicture('/tmp/a.png', 'Day.png', 'Share');
    await jest.advanceTimersByTimeAsync(2000);
    await expect(done).resolves.toBeUndefined();
  });

  it('never counts on Android, which can’t tell', async () => {
    mockPlatform.OS = 'android';
    const onShared = jest.fn();
    await sharePicture('/tmp/a.png', 'Day.png', 'Share', onShared);
    expect(mockShareAsync).toHaveBeenCalled();
    expect(onShared).not.toHaveBeenCalled();
    expect(reportsShares()).toBe(false);
  });

  it('says so when there is no picture', async () => {
    await expect(sharePicture(undefined, 'Day.png', 'Share')).rejects.toThrow('Sharing unavailable');
  });
});
