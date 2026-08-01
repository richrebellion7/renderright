// The baseline Playground (captured at CAPTURING_BASELINE, and by every other engine's
// tests) always runs on port 5173 (see screenshot/config.ts's PLAYGROUND_BASE_URL) —
// Verification's provisioned instances always use a different, dynamically-allocated
// port, never that one, so a verification run can never collide with the
// already-running baseline Playground the rest of the pipeline depends on.
//
// Originally a single fixed port (5174): correct for one provisioning attempt at a
// time, but Vitest runs test files in parallel by default, and more than one of this
// project's test files independently drives real Verification — a fixed, shared port
// meant concurrent attempts (across files, or the patched vs. baseline-classification
// attempt landing at the same moment under load) could collide, and `--strictPort`
// makes a colliding attempt fail outright. Each attempt now claims its own ephemeral
// OS-assigned port instead, so concurrent provisioning attempts can never collide.
import { createServer } from 'node:net';

export async function allocateVerificationPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate an ephemeral port: unexpected server address.'));
        return;
      }
      const { port } = address;
      server.close(() => resolve(port));
    });
  });
}

export function verificationBaseUrl(port: number): string {
  return `http://localhost:${port}`;
}
