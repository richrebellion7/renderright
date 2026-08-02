import { chromium, type Browser } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ElementGeometry, RunCapture } from '../../types/index.js';
import { PLAYGROUND_BASE_URL, ROUTES, VIEWPORTS } from './config.js';
import { extractGeometryInPage, FEATURE_BADGES_CONTAINER_SELECTOR } from './domGeometry.js';

const CORE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SCREENSHOTS_DIR = join(CORE_ROOT, 'screenshots');

function routeSlug(route: string): string {
  return route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '-');
}

/**
 * Milestone 9: Verification captures against a different, dedicated port (see
 * verification/environment/ports.ts) than the baseline Playground. Baseline filenames
 * stay exactly as they've always been (no suffix) — this only adds a distinguishing
 * suffix for any other base URL, so a verification capture of the same route+viewport
 * can never collide with (overwrite) the baseline's own screenshot file.
 */
function screenshotFileName(route: string, viewport: string, baseUrl: string): string {
  if (baseUrl === PLAYGROUND_BASE_URL) {
    return `${routeSlug(route)}-${viewport}.png`;
  }
  const port = (() => {
    try {
      return new URL(baseUrl).port || 'unknown';
    } catch {
      return 'unknown';
    }
  })();
  return `${routeSlug(route)}-${viewport}-port${port}.png`;
}

/**
 * Fails fast with a specific, actionable error if the given URL isn't already
 * reachable, instead of letting Playwright hang or surface an opaque navigation
 * timeout later.
 */
async function assertReachable(baseUrl: string): Promise<void> {
  try {
    await fetch(baseUrl, { signal: AbortSignal.timeout(3000) });
  } catch {
    throw new Error(
      `Cannot reach the dev server at ${baseUrl}. ` +
        'Start it first with "npm run dev --workspace=playground" (from the repo root), then retry.',
    );
  }
}

/**
 * Captures a full-page PNG screenshot plus scoped DOM geometry for a single route +
 * viewport combination against an already-running dev server at any base URL —
 * Milestone 9's Verification engine needs this against its own provisioned,
 * dedicated-port instance, not just the baseline Playground at PLAYGROUND_BASE_URL.
 * Reuses a caller-provided Browser instance if given (so a caller capturing several
 * points in a loop, e.g. Verification's reRunDetectors, doesn't pay for a fresh
 * browser launch per point); otherwise launches and closes its own.
 */
export async function captureRouteViewport(
  baseUrl: string,
  route: string,
  viewport: keyof typeof VIEWPORTS,
  browser?: Browser,
): Promise<RunCapture> {
  if (!existsSync(SCREENSHOTS_DIR)) {
    mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }

  const ownsBrowser = !browser;
  const activeBrowser = browser ?? (await chromium.launch({ headless: true }));

  try {
    const context = await activeBrowser.newContext({ viewport: VIEWPORTS[viewport] });
    const page = await context.newPage();

    try {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'networkidle' });

      const fileName = screenshotFileName(route, viewport, baseUrl);
      const absoluteScreenshotPath = join(SCREENSHOTS_DIR, fileName);
      await page.screenshot({ path: absoluteScreenshotPath, fullPage: true });

      const elements: ElementGeometry[] = await page.evaluate(
        extractGeometryInPage,
        FEATURE_BADGES_CONTAINER_SELECTOR,
      );

      return {
        route,
        viewport,
        screenshotPath: `core/screenshots/${fileName}`,
        elements,
      };
    } finally {
      await context.close();
    }
  } finally {
    if (ownsBrowser) {
      await activeBrowser.close();
    }
  }
}

/**
 * Captures a full-page PNG screenshot plus scoped DOM geometry for every route x
 * viewport combination against an already-running dev server at any base URL, given any
 * route list. Launches one headless Chromium instance, reused across captures via a
 * fresh browser context per capture, and closes everything cleanly before returning.
 *
 * v1 productization: generalizes captureAllRoutesAndViewports (below, kept as a thin
 * wrapper with its exact prior behavior unchanged) so the web layer can point Screenshot
 * at a user-selected repository's dev server/deployed URL and route list instead of the
 * fixed Playground constants — the same capture mechanics, no change to how a single
 * point is captured.
 */
export async function captureRoutesAndViewports(baseUrl: string, routes: readonly string[]): Promise<RunCapture[]> {
  await assertReachable(baseUrl);

  const captures: RunCapture[] = [];
  const browser = await chromium.launch({ headless: true });

  try {
    for (const route of routes) {
      for (const viewportName of Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]) {
        captures.push(await captureRouteViewport(baseUrl, route, viewportName, browser));
      }
    }
  } finally {
    await browser.close();
  }

  return captures;
}

/**
 * Captures every route x viewport combination (2 routes x 2 viewports = 4 captures)
 * against the already-running Playground dev server specifically — unchanged behavior,
 * now a thin wrapper over the generalized captureRoutesAndViewports above.
 */
export async function captureAllRoutesAndViewports(): Promise<RunCapture[]> {
  return captureRoutesAndViewports(PLAYGROUND_BASE_URL, ROUTES);
}
