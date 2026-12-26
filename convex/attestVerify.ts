'use node';

import { v } from 'convex/values';
import { verifyAttestation } from '../src/server/appAttest';
import { internalAction } from './_generated/server';

/** Checks what Apple signed, and names the phone's key. Null when any check fails. */
export const verify = internalAction({
  args: { keyId: v.string(), attestation: v.string(), challengeHash: v.string() },
  handler: async (_ctx, { keyId, attestation, challengeHash }): Promise<{ keyHash: string | null }> => {
    try {
      return verifyAttestation(
        { attestation: Buffer.from(attestation, 'base64'), keyId, clientDataHash: Buffer.from(challengeHash, 'hex') },
        // Set on staging only, for builds run from Xcode.
        { allowDevelopment: /^(1|true|yes|on)$/i.test(process.env.APP_ATTEST_ALLOW_DEVELOPMENT?.trim() ?? '') },
      );
    } catch (error) {
      console.error('Attestation refused:', error instanceof Error ? error.message : 'unknown');
      return { keyHash: null };
    }
  },
});
