import { describe, expect, it } from '@jest/globals';
import { normalizeTesterCode } from '../convex/testerCode';
import { redeemTesterCode } from '../src/services/cloudSession';

const reply = (status: number, body: unknown) => async () =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

describe('tester codes', () => {
  it('reads a code however it was typed', () => {
    expect(normalizeTesterCode(' kaki abcde–fghjk\n')).toBe('KAKIABCDEFGHJK');
  });

  it('says what went wrong in plain words', async () => {
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(200, { ok: true }) })).toBeNull();
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(400, { reason: 'not_found' }) })).toMatch(/didn’t work/);
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(400, { reason: 'too_many_phones' }) })).toMatch(/3 phones/);
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(500, {}) })).toMatch(/internet/);
  });
});
