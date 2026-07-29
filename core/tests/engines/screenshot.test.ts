import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { captureBaseline } from '../../src/engines/screenshot/index.js';
import type { ElementGeometry, RunCapture } from '../../src/types/index.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FEATURE_BADGES_SELECTOR = 'div.flex.gap-2.px-4.py-2';

let captures: RunCapture[];

beforeAll(async () => {
  captures = await captureBaseline();
}, 60_000);

function findCapture(route: string, viewport: 'mobile' | 'desktop'): RunCapture {
  const capture = captures.find((c) => c.route === route && c.viewport === viewport);
  if (!capture) throw new Error(`No capture found for ${route} @ ${viewport}`);
  return capture;
}

function intersects(a: ElementGeometry['boundingRect'], b: ElementGeometry['boundingRect']): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

describe('Screenshot engine — real Playground capture', () => {
  it('captures all 4 route x viewport combinations, each with a real screenshot file on disk', () => {
    expect(captures).toHaveLength(4);
    for (const capture of captures) {
      expect(capture.screenshotPath).toMatch(/^core\/screenshots\/.+\.png$/);
      expect(existsSync(join(REPO_ROOT, capture.screenshotPath))).toBe(true);
    }
  });

  it('scopes captured elements to only img, h3, and the FeatureBadges container/children', () => {
    for (const capture of captures) {
      for (const el of capture.elements) {
        const isImg = el.selector.startsWith('img[');
        const isH3 = el.selector.startsWith('h3:');
        const isFeatureBadges = el.selector.startsWith(FEATURE_BADGES_SELECTOR);
        expect(isImg || isH3 || isFeatureBadges).toBe(true);
      }
    }
  });

  it('flags naturalWidth === 0 for the desk-lamp image, and no other image, on /products', () => {
    const capture = findCapture('/products', 'desktop');
    const images = capture.elements.filter((el) => el.selector.startsWith('img['));
    expect(images).toHaveLength(6);

    const deskLamp = images.find((el) => el.selector.includes('Minimalist Desk Lamp'));
    expect(deskLamp?.naturalWidth).toBe(0);
    expect(deskLamp?.naturalHeight).toBe(0);

    const others = images.filter((el) => el !== deskLamp);
    expect(others).toHaveLength(5);
    for (const img of others) {
      expect(img.naturalWidth).toBeGreaterThan(0);
      expect(img.naturalHeight).toBeGreaterThan(0);
    }
  });

  it('flags scrollWidth > clientWidth for the over-ear-headphones h3, and no other h3, on /products', () => {
    const capture = findCapture('/products', 'desktop');
    const headings = capture.elements.filter((el) => el.selector.startsWith('h3:'));
    expect(headings).toHaveLength(6);

    const headphones = headings.find((el) => el.selector.includes('Premium Noise-Cancelling'));
    expect(headphones).toBeDefined();
    expect(headphones!.scrollWidth).toBeGreaterThan(headphones!.clientWidth);

    const others = headings.filter((el) => el !== headphones);
    expect(others).toHaveLength(5);
    for (const h of others) {
      expect(h.scrollWidth).toBe(h.clientWidth);
    }
  });

  it('shows the FeatureBadges container overflowing its badges at mobile, contained at desktop, flex-wrap: nowrap throughout', () => {
    const mobile = findCapture('/products', 'mobile');
    const desktop = findCapture('/products', 'desktop');

    const mobileContainer = mobile.elements.find((el) => el.selector === FEATURE_BADGES_SELECTOR);
    const desktopContainer = desktop.elements.find((el) => el.selector === FEATURE_BADGES_SELECTOR);
    expect(mobileContainer).toBeDefined();
    expect(desktopContainer).toBeDefined();

    // The real signature of this defect: the 4 badges collectively spill past the
    // container's own right edge at mobile width (scrollWidth > clientWidth), while at
    // desktop there's enough room and no overflow occurs.
    expect(mobileContainer!.scrollWidth).toBeGreaterThan(mobileContainer!.clientWidth);
    expect(desktopContainer!.scrollWidth).toBe(desktopContainer!.clientWidth);

    expect(mobileContainer!.computedStyle.flexWrap).toBe('nowrap');
    expect(desktopContainer!.computedStyle.flexWrap).toBe('nowrap');

    const mobileBadges = mobile.elements.filter(
      (el) => el.selector.startsWith(FEATURE_BADGES_SELECTOR) && el !== mobileContainer,
    );
    expect(mobileBadges).toHaveLength(4);

    // Verified directly against the real DOM before writing this test: the badges do NOT
    // physically overlap each other. flex-shrink is blocked by the nowrap text's
    // min-content size, so items lay out sequentially with normal gaps and simply extend
    // past the container's boundary as a group, rather than compressing into one another.
    // The pairwise-intersection check below documents that — it's expected to be empty.
    const pairwiseIntersections: Array<[number, number]> = [];
    for (let i = 0; i < mobileBadges.length; i++) {
      for (let j = i + 1; j < mobileBadges.length; j++) {
        if (intersects(mobileBadges[i].boundingRect, mobileBadges[j].boundingRect)) {
          pairwiseIntersections.push([i, j]);
        }
      }
    }
    expect(pairwiseIntersections).toHaveLength(0);

    // The actual "spills past the viewport" symptom: the last badge's right edge extends
    // past the container's own right edge at mobile, and stays within it at desktop.
    const lastMobileBadge = mobileBadges[mobileBadges.length - 1];
    expect(lastMobileBadge.boundingRect.right).toBeGreaterThan(mobileContainer!.boundingRect.right);

    const desktopBadges = desktop.elements.filter(
      (el) => el.selector.startsWith(FEATURE_BADGES_SELECTOR) && el !== desktopContainer,
    );
    const lastDesktopBadge = desktopBadges[desktopBadges.length - 1];
    expect(lastDesktopBadge.boundingRect.right).toBeLessThanOrEqual(desktopContainer!.boundingRect.right + 0.5);
  });

  it('shows no anomaly on any other image or h3 across every captured route x viewport', () => {
    for (const capture of captures) {
      for (const el of capture.elements) {
        if (el.selector.startsWith('img[') && !el.selector.includes('Minimalist Desk Lamp')) {
          expect(el.naturalWidth, `${el.selector} on ${capture.route}@${capture.viewport}`).toBeGreaterThan(0);
        }
        if (el.selector.startsWith('h3:') && !el.selector.includes('Premium Noise-Cancelling')) {
          expect(el.scrollWidth, `${el.selector} on ${capture.route}@${capture.viewport}`).toBe(el.clientWidth);
        }
      }
    }
  });
});
