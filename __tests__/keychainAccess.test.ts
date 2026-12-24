/// <reference types="jest" />
const mockKeychain = new Map<string, { value: string; access?: number }>();
const mockState = { locked: false, failOn: '' };

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  WHEN_UNLOCKED: 5,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => {
    if (mockState.locked) throw new Error('locked');
    return mockKeychain.get(key)?.value ?? null;
  },
  setItemAsync: async (key: string, value: string, options?: { keychainAccessible?: number }) => {
    if (mockState.locked || key === mockState.failOn) throw new Error('failed');
    mockKeychain.set(key, { value, access: options?.keychainAccessible });
  },
  deleteItemAsync: async (key: string) => void mockKeychain.delete(key),
}));

import { ensureCloudSession } from '../src/services/cloudSession';
import { getGeminiApiKey, setGeminiApiKey, setSecureItem, THIS_PHONE_ONLY_KEYS, tightenStoredKeys } from '../src/services/secureKeys';

beforeEach(() => {
  mockKeychain.clear();
  Object.assign(mockState, { locked: false, failOn: '' });
});

it('saves keys and tokens for this phone only', async () => {
  for (const key of THIS_PHONE_ONLY_KEYS) await setSecureItem(key, 'secret');
  for (const key of THIS_PHONE_ONLY_KEYS) expect(mockKeychain.get(key)?.access).toBe(6);
  expect(THIS_PHONE_ONLY_KEYS).toEqual(
    expect.arrayContaining([
      'gemini_api_key',
      'ai_plan_token_pass_key',
      'ai_plan_opencode_go_key',
      'ai_plan_claude_key',
      'ai_plan_openai_key',
      'cloud_session_token',
      'mcp_api_token',
    ]),
  );
  await setSecureItem('cloud_device_id', 'id');
  expect(mockKeychain.get('cloud_device_id')?.access).toBe(0);
});

it('re-saves older values once', async () => {
  mockKeychain.set('gemini_api_key', { value: 'g', access: 5 });
  mockKeychain.set('cloud_device_id', { value: 'd', access: 5 });
  await tightenStoredKeys();
  expect(mockKeychain.get('gemini_api_key')).toEqual({ value: 'g', access: 6 });
  expect(mockKeychain.get('cloud_device_id')).toEqual({ value: 'd', access: 0 });
  expect(mockKeychain.has('deepseek_api_key')).toBe(false);
  mockKeychain.set('gemini_api_key', { value: 'g', access: 5 });
  await tightenStoredKeys();
  expect(mockKeychain.get('gemini_api_key')?.access).toBe(5); // Not run again.
});

it('keeps every value when a re-save fails, and tries again next time', async () => {
  mockKeychain.set('gemini_api_key', { value: 'g', access: 5 });
  mockKeychain.set('cloud_session_token', { value: 's', access: 5 });
  mockState.failOn = 'cloud_session_token';
  await tightenStoredKeys();
  expect(mockKeychain.get('cloud_session_token')).toEqual({ value: 's', access: 5 });
  mockState.failOn = '';
  await tightenStoredKeys();
  expect(mockKeychain.get('cloud_session_token')).toEqual({ value: 's', access: 6 });
  await setGeminiApiKey('new');
  expect(await getGeminiApiKey()).toBe('new');
});

it('never makes a second identity while the phone is locked', async () => {
  mockKeychain.set('cloud_device_id', { value: 'd', access: 0 });
  mockState.locked = true;
  const fetchImpl = jest.fn();
  expect(await ensureCloudSession(undefined, { fetchImpl })).toBeNull();
  expect(fetchImpl).not.toHaveBeenCalled();
  expect(mockKeychain.get('cloud_device_id')?.value).toBe('d');
});
