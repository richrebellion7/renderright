import type { DetectedIssue, RunCapture } from '../../../types/index.js';
import type { Detector } from '../types.js';
import { CONFIDENCE_SATURATION_RATIO, MIN_OVERFLOW_PX, confidenceFromOverflowRatio } from '../confidence.js';
import { exceedsNoiseFloor, measureOverflow } from '../shared/overflowMeasurement.js';

function routeSlug(route: string): string {
  return route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '-');
}

function isH3Element(selector: string): boolean {
  return selector.startsWith('h3:');
}

export const textOverflowDetector: Detector = {
  type: 'text-overflow',
  detect(capture: RunCapture): DetectedIssue[] {
    const issues: DetectedIssue[] = [];
    let index = 0;

    for (const element of capture.elements) {
      if (!isH3Element(element.selector)) continue;

      const measurement = measureOverflow(element.scrollWidth, element.clientWidth);
      // scrollWidth > clientWidth alone doesn't mean the text visually escapes its box:
      // scrollWidth reports the unclipped intrinsic content width regardless of CSS
      // clipping, so a `.truncate`-style fix (overflow: hidden) still measures as
      // "overflowing" even though nothing is visible outside the box. Only `visible` (the
      // default, and the only other value present anywhere in this repository today)
      // lets content actually escape; that's the real condition for this defect.
      const isVisuallyEscaping = element.computedStyle.overflow === 'visible';

      if (isVisuallyEscaping && exceedsNoiseFloor(measurement, MIN_OVERFLOW_PX)) {
        issues.push({
          id: `issue-text-overflow-${routeSlug(capture.route)}-${capture.viewport}-${index}`,
          type: 'text-overflow',
          route: capture.route,
          viewport: capture.viewport,
          elementSelector: element.selector,
          geometryEvidence: {
            scrollWidth: measurement.scrollWidth,
            clientWidth: measurement.clientWidth,
            overflowPx: measurement.overflowPx,
          },
          confidence: confidenceFromOverflowRatio(measurement.overflowRatio, CONFIDENCE_SATURATION_RATIO),
        });
      }

      index += 1;
    }

    return issues;
  },
};
