import { chromium } from 'playwright';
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
 * Fails fast with a specific, actionable error if the Playground isn't already running,
 * instead of letting Playwright hang or surface an opaque navigation timeout later.
 */
async function assertPlaygroundIsReachable(): Promise<void> {
  try {
    await fetch(PLAYGROUND_BASE_URL, { signal: AbortSignal.timeout(3000) });
  } catch {
    throw new Error(
      `Cannot reach the Playground dev server at ${PLAYGROUND_BASE_URL}. ` +
        'Start it first with "npm run dev --workspace=playground" (from the repo root), then retry.',
    );
  }
}

/**
 * Captures a full-page PNG screenshot plus scoped DOM geometry for every route x
 * viewport combination (2 routes x 2 viewports = 4 captures) against the already-running
 * Playground dev server. Launches one headless Chromium instance, reused across captures
 * via a fresh browser context per capture, and closes everything cleanly before returning.
 */
export async function captureAllRoutesAndViewports(): Promise<RunCapture[]> {
  await assertPlaygroundIsReachable();

  if (!existsSync(SCREENSHOTS_DIR)) {
    mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  }

  const captures: RunCapture[] = [];
  const browser = await chromium.launch({ headless: true });

  try {
    for (const route of ROUTES) {
      for (const viewportName of Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]) {
        const context = await browser.newContext({ viewport: VIEWPORTS[viewportName] });
        const page = await context.newPage();

        try {
          await page.goto(`${PLAYGROUND_BASE_URL}${route}`, { waitUntil: 'networkidle' });

          const fileName = `${routeSlug(route)}-${viewportName}.png`;
          const absoluteScreenshotPath = join(SCREENSHOTS_DIR, fileName);
          await page.screenshot({ path: absoluteScreenshotPath, fullPage: true });

          const elements: ElementGeometry[] = await page.evaluate(
            extractGeometryInPage,
            FEATURE_BADGES_CONTAINER_SELECTOR,
          );

          captures.push({
            route,
            viewport: viewportName,
            screenshotPath: `core/screenshots/${fileName}`,
            elements,
          });
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }

  return captures;
}
