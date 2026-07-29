// Public entrypoint for the Screenshot engine. Real Playwright-driven implementation
// (Milestone 3) — same exported function name/signature the orchestrator has called
// since Milestone 2, now backed by a live capture of the running Playground app.
import type { RunCapture } from '../../types/index.js';
import { captureAllRoutesAndViewports } from './capture.js';

/** Captures real RunCaptures for every route x viewport combination via Playwright. */
export async function captureBaseline(): Promise<RunCapture[]> {
  return captureAllRoutesAndViewports();
}
