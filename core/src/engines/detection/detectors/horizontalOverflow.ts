import type { DetectedIssue, RunCapture } from '../../../types/index.js';
import type { Detector } from '../types.js';
import { CONFIDENCE_SATURATION_RATIO, MIN_OVERFLOW_PX, confidenceFromOverflowRatio } from '../confidence.js';
import { exceedsNoiseFloor, measureOverflow } from '../shared/overflowMeasurement.js';
import { FEATURE_BADGES_CONTAINER_SELECTOR } from '../../screenshot/domGeometry.js';

function routeSlug(route: string): string {
  return route === '/' ? 'home' : route.replace(/^\//, '').replace(/\//g, '-');
}

// Corrected per the real Milestone 3 measurement: the FeatureBadges children never
// physically overlap each other (flex-shrink is blocked by each badge's
// whitespace-nowrap min-content size, so they lay out sequentially with normal gaps).
// The real defect is the container's own content overflowing its box because
// flex-wrap: nowrap prevents the badges from wrapping to a second line. This detector
// therefore checks the container's own scrollWidth/clientWidth — it does NOT implement
// or reference any sibling bounding-box intersection logic.
export const horizontalOverflowDetector: Detector = {
  type: 'horizontal-overflow',
  detect(capture: RunCapture): DetectedIssue[] {
    const container = capture.elements.find((element) => element.selector === FEATURE_BADGES_CONTAINER_SELECTOR);
    if (!container) return [];
    if (container.computedStyle.flexWrap !== 'nowrap') return [];

    const measurement = measureOverflow(container.scrollWidth, container.clientWidth);
    if (!exceedsNoiseFloor(measurement, MIN_OVERFLOW_PX)) return [];

    return [
      {
        id: `issue-horizontal-overflow-${routeSlug(capture.route)}-${capture.viewport}`,
        type: 'horizontal-overflow',
        route: capture.route,
        viewport: capture.viewport,
        elementSelector: container.selector,
        geometryEvidence: {
          flexWrapComputed: container.computedStyle.flexWrap,
          scrollWidth: measurement.scrollWidth,
          clientWidth: measurement.clientWidth,
          overflowPx: measurement.overflowPx,
        },
        confidence: confidenceFromOverflowRatio(measurement.overflowRatio, CONFIDENCE_SATURATION_RATIO),
      },
    ];
  },
};
