// The baseline Playground (captured at CAPTURING_BASELINE, and by every other engine's
// tests) always runs on port 5173 (see screenshot/config.ts's PLAYGROUND_BASE_URL).
// Verification needs its own, fixed, dedicated port for the patched (and, when
// classifying a build failure, clean-baseline-comparison) instances it provisions —
// distinct from 5173 so a verification run can never collide with the already-running
// baseline Playground the rest of the pipeline depends on.
export const VERIFICATION_PORT = 5174;

export const VERIFICATION_BASE_URL = `http://localhost:${VERIFICATION_PORT}`;
