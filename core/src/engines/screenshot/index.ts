// STUB: will be replaced with real Playwright-driven capture in a later milestone.
// Returns hardcoded RunCaptures modeling the Playground's known layout at both viewports.
import type { RunCapture } from '../../types/index.js';

const DESK_LAMP_IMG_SELECTOR = '[data-product-id="desk-lamp"] img';
const HEADPHONES_TITLE_SELECTOR = '[data-product-id="over-ear-headphones"] h3';
const FEATURE_BADGES_SELECTOR = '.feature-badges-container';

const desktopCapture: RunCapture = {
  route: '/products',
  viewport: 'desktop',
  screenshotPath: 'core/fixtures/screenshots/products-desktop.png',
  elements: [
    {
      selector: DESK_LAMP_IMG_SELECTOR,
      boundingRect: { x: 24, y: 420, width: 400, height: 192, top: 420, right: 424, bottom: 612, left: 24 },
      scrollWidth: 400,
      clientWidth: 400,
      naturalWidth: 0,
      naturalHeight: 0,
      computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    },
    {
      selector: HEADPHONES_TITLE_SELECTOR,
      boundingRect: { x: 448, y: 620, width: 286, height: 24, top: 620, right: 734, bottom: 644, left: 448 },
      scrollWidth: 480,
      clientWidth: 286,
      naturalWidth: null,
      naturalHeight: null,
      computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    },
  ],
};

const mobileCapture: RunCapture = {
  route: '/products',
  viewport: 'mobile',
  screenshotPath: 'core/fixtures/screenshots/products-mobile.png',
  elements: [
    {
      selector: DESK_LAMP_IMG_SELECTOR,
      boundingRect: { x: 16, y: 780, width: 358, height: 192, top: 780, right: 374, bottom: 972, left: 16 },
      scrollWidth: 358,
      clientWidth: 358,
      naturalWidth: 0,
      naturalHeight: 0,
      computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    },
    {
      selector: HEADPHONES_TITLE_SELECTOR,
      boundingRect: { x: 32, y: 460, width: 286, height: 24, top: 460, right: 318, bottom: 484, left: 32 },
      scrollWidth: 480,
      clientWidth: 286,
      naturalWidth: null,
      naturalHeight: null,
      computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    },
    {
      selector: FEATURE_BADGES_SELECTOR,
      boundingRect: { x: 0, y: 64, width: 390, height: 40, top: 64, right: 390, bottom: 104, left: 0 },
      scrollWidth: 521,
      clientWidth: 390,
      naturalWidth: null,
      naturalHeight: null,
      computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    },
  ],
};

/** Returns fixture captures for the Playground's /products route at desktop and mobile viewports. */
export async function captureBaseline(): Promise<RunCapture[]> {
  return [desktopCapture, mobileCapture];
}
