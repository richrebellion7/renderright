import { describe, expect, it } from 'vitest';
import { horizontalOverflowDetector } from '../../../src/engines/detection/detectors/horizontalOverflow.js';
import { FEATURE_BADGES_CONTAINER_SELECTOR } from '../../../src/engines/screenshot/domGeometry.js';
import { MIN_OVERFLOW_PX } from '../../../src/engines/detection/confidence.js';
import type { ElementGeometry, RunCapture } from '../../../src/types/index.js';

function makeContainer(overrides: Partial<ElementGeometry> = {}): ElementGeometry {
  return {
    selector: FEATURE_BADGES_CONTAINER_SELECTOR,
    boundingRect: { x: 0, y: 60, width: 390, height: 48, top: 60, right: 390, bottom: 108, left: 0 },
    scrollWidth: 390,
    clientWidth: 390,
    naturalWidth: null,
    naturalHeight: null,
    computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    ...overrides,
  };
}

function makeBadgeChild(n: number): ElementGeometry {
  return {
    selector: `${FEATURE_BADGES_CONTAINER_SELECTOR} > :nth-child(${n})`,
    boundingRect: { x: 0, y: 68, width: 50, height: 32, top: 68, right: 50, bottom: 100, left: 0 },
    scrollWidth: 50,
    clientWidth: 50,
    naturalWidth: null,
    naturalHeight: null,
    computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
  };
}

function makeCapture(elements: ElementGeometry[], overrides: Partial<RunCapture> = {}): RunCapture {
  return {
    route: '/products',
    viewport: 'mobile',
    screenshotPath: 'core/screenshots/products-mobile.png',
    elements,
    ...overrides,
  };
}

describe('horizontalOverflowDetector', () => {
  it('flags the container when flex-wrap is nowrap and it overflows, with exact evidence and confidence', () => {
    const capture = makeCapture([makeContainer({ scrollWidth: 489, clientWidth: 390 })]);
    const issues = horizontalOverflowDetector.detect(capture);

    expect(issues).toHaveLength(1);
    expect(issues[0].type).toBe('horizontal-overflow');
    expect(issues[0].geometryEvidence).toEqual({
      flexWrapComputed: 'nowrap',
      scrollWidth: 489,
      clientWidth: 390,
      overflowPx: 99,
    });
    // overflowRatio = 99/390 = 0.25384615384615383; ratio/saturation(0.5) = 0.5076923076923077
    // confidence = 0.5 + 0.5076923076923077 * 0.5 = 0.7538461538461538
    expect(issues[0].confidence).toBeCloseTo(0.7538461538461538, 10);
  });

  it('does not flag when flex-wrap is not nowrap, even if the container is overflowing', () => {
    const capture = makeCapture([
      makeContainer({ scrollWidth: 489, clientWidth: 390, computedStyle: { flexWrap: 'wrap', overflow: 'visible' } }),
    ]);
    expect(horizontalOverflowDetector.detect(capture)).toHaveLength(0);
  });

  it('does not flag overflow exactly at the noise floor', () => {
    const capture = makeCapture([makeContainer({ scrollWidth: 390 + MIN_OVERFLOW_PX, clientWidth: 390 })]);
    expect(horizontalOverflowDetector.detect(capture)).toHaveLength(0);
  });

  it('flags overflow just one pixel above the noise floor', () => {
    const capture = makeCapture([makeContainer({ scrollWidth: 390 + MIN_OVERFLOW_PX + 1, clientWidth: 390 })]);
    expect(horizontalOverflowDetector.detect(capture)).toHaveLength(1);
  });

  it('produces zero detections when the container is not overflowing (e.g. desktop)', () => {
    const capture = makeCapture([makeContainer({ scrollWidth: 1425, clientWidth: 1425 })], { viewport: 'desktop' });
    expect(horizontalOverflowDetector.detect(capture)).toHaveLength(0);
  });

  it('produces zero detections when the container element is absent from the capture', () => {
    expect(horizontalOverflowDetector.detect(makeCapture([]))).toHaveLength(0);
  });

  it('detects purely from the container own scrollWidth/clientWidth, never from sibling bounding boxes', () => {
    // Badge children present, but the container itself is not overflowing — must NOT be
    // flagged. This detector must never implement or reference sibling bounding-box
    // intersection: that is not the real defect mechanism (see Milestone 3's finding).
    const capture = makeCapture([
      makeContainer({ scrollWidth: 390, clientWidth: 390 }),
      makeBadgeChild(1),
      makeBadgeChild(2),
      makeBadgeChild(3),
      makeBadgeChild(4),
    ]);
    expect(horizontalOverflowDetector.detect(capture)).toHaveLength(0);
  });
});
