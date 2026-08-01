import { describe, expect, it } from 'vitest';
import { allocateVerificationPort, verificationBaseUrl } from '../../../src/engines/verification/environment/ports.js';

describe('allocateVerificationPort', () => {
  it('allocates a valid, distinct ephemeral port on each call, so concurrent provisioning attempts can never collide', async () => {
    const [a, b, c] = await Promise.all([allocateVerificationPort(), allocateVerificationPort(), allocateVerificationPort()]);

    for (const port of [a, b, c]) {
      expect(Number.isInteger(port)).toBe(true);
      expect(port).toBeGreaterThan(0);
      expect(port).toBeLessThan(65536);
    }
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('verificationBaseUrl', () => {
  it('formats a localhost URL for the given port', () => {
    expect(verificationBaseUrl(54321)).toBe('http://localhost:54321');
  });
});
