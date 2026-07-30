import type { DetectedIssue, RunCapture } from '../../../types/index.js';
import type { Detector } from '../types.js';

/**
 * Minimum rendered size (px, required in both width and height) an <img> must have to
 * be flagged. Guards against false positives on intentionally tiny/invisible elements
 * (e.g. 1x1 tracking pixels) that happen to have naturalWidth === 0 for unrelated
 * reasons — without needing a vision model to tell "broken" from "invisible on purpose".
 */
export const MIN_RENDERED_SIZE_PX = 10;

function routeSlug(route: string): string {
  return route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '-');
}

function isImgElement(selector: string): boolean {
  return selector.startsWith('img[');
}

export const missingImageDetector: Detector = {
  type: 'missing-image',
  detect(capture: RunCapture): DetectedIssue[] {
    const issues: DetectedIssue[] = [];
    let index = 0;

    for (const element of capture.elements) {
      if (!isImgElement(element.selector)) continue;

      const isBroken = element.naturalWidth === 0;
      const isVisiblySized =
        element.boundingRect.width > MIN_RENDERED_SIZE_PX && element.boundingRect.height > MIN_RENDERED_SIZE_PX;

      if (isBroken && isVisiblySized) {
        issues.push({
          id: `issue-missing-image-${routeSlug(capture.route)}-${capture.viewport}-${index}`,
          type: 'missing-image',
          route: capture.route,
          viewport: capture.viewport,
          elementSelector: element.selector,
          geometryEvidence: {
            naturalWidth: element.naturalWidth,
            naturalHeight: element.naturalHeight,
            elementSelector: element.selector,
          },
          // naturalWidth === 0 is reported directly by the browser's own image-decoding
          // pipeline once a load has failed — it's a binary, unambiguous fact, not a
          // matter of degree like overflow. Combined with the visible-size guard above
          // (ruling out intentionally tiny/hidden elements), there's no remaining
          // uncertainty to hedge with a lower confidence value.
          confidence: 1.0,
        });
      }

      index += 1;
    }

    return issues;
  },
};
