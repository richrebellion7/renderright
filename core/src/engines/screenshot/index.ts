// Public entrypoint for the Screenshot engine. Real Playwright-driven implementation
// (Milestone 3) — same exported function name/signature the orchestrator has called
// since Milestone 2, now backed by a live capture of the running Playground app.
import type { RunCapture } from '../../types/index.js';
import { captureAllRoutesAndViewports, captureRoutesAndViewports } from './capture.js';
import { PLAYGROUND_BASE_URL, ROUTES } from './config.js';

/**
 * v1 productization: optional per-run override of the target base URL and route list —
 * additive, defaults to the exact prior behavior (the fixed Playground URL and its full
 * known route list) when omitted, so every existing caller/test is unaffected.
 */
export interface CaptureBaselineOptions {
  baseUrl?: string;
  routes?: readonly string[];
}

/**
 * Captures real RunCaptures for every route x viewport combination via Playwright.
 * Defaults to the Playground's fixed base URL and full route list; a caller may instead
 * target any other already-running dev server or deployed URL with its own route list
 * (the web layer's repository/URL-mode selection, Section 3/11 of the v1 handoff).
 */
export async function captureBaseline(options: CaptureBaselineOptions = {}): Promise<RunCapture[]> {
  if (options.baseUrl === undefined && options.routes === undefined) {
    return captureAllRoutesAndViewports();
  }
  return captureRoutesAndViewports(options.baseUrl ?? PLAYGROUND_BASE_URL, options.routes ?? ROUTES);
}
