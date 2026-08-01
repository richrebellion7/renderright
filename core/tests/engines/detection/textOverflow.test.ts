import { describe, expect, it } from 'vitest';
import { textOverflowDetector } from '../../../src/engines/detection/detectors/textOverflow.js';
import { MIN_OVERFLOW_PX } from '../../../src/engines/detection/confidence.js';
import type { ElementGeometry, RunCapture } from '../../../src/types/index.js';

function makeElement(overrides: Partial<ElementGeometry> = {}): ElementGeometry {
  return {
    selector: 'h3:has-text("Some Product")',
    boundingRect: { x: 0, y: 0, width: 286, height: 24, top: 0, right: 286, bottom: 24, left: 0 },
    scrollWidth: 286,
    clientWidth: 286,
    naturalWidth: null,
    naturalHeight: null,
    computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    ...overrides,
  };
}

function makeCapture(elements: ElementGeometry[], overrides: Partial<RunCapture> = {}): RunCapture {
  return {
    route: '/products',
    viewport: 'desktop',
    screenshotPath: 'core/screenshots/products-desktop.png',
    elements,
    ...overrides,
  };
}

describe('textOverflowDetector', () => {
  it('flags a clearly overflowing h3, with exact evidence and saturated confidence', () => {
    const capture = makeCapture([makeElement({ scrollWidth: 200, clientWidth: 100 })]);
    const issues = textOverflowDetector.detect(capture);

    expect(issues).toHaveLength(1);
    expect(issues[0].type).toBe('text-overflow');
    expect(issues[0].geometryEvidence).toEqual({ scrollWidth: 200, clientWidth: 100, overflowPx: 100 });
    // overflowRatio = 100/100 = 1.0, at/beyond CONFIDENCE_SATURATION_RATIO (0.5) -> saturates to 1.0
    expect(issues[0].confidence).toBe(1.0);
  });

  it('computes the exact non-saturated confidence for a modest overflow', () => {
    // overflowPx = 3, overflowRatio = 3/100 = 0.03
    // clamped = min(0.03 / 0.5, 1) = 0.06 -> confidence = 0.5 + 0.06 * 0.5 = 0.53
    const capture = makeCapture([makeElement({ scrollWidth: 103, clientWidth: 100 })]);
    const issues = textOverflowDetector.detect(capture);

    expect(issues).toHaveLength(1);
    expect(issues[0].confidence).toBeCloseTo(0.53, 10);
  });

  it('does not flag overflow exactly at the noise floor', () => {
    const capture = makeCapture([makeElement({ scrollWidth: 100 + MIN_OVERFLOW_PX, clientWidth: 100 })]);
    expect(textOverflowDetector.detect(capture)).toHaveLength(0);
  });

  it('flags overflow just one pixel above the noise floor', () => {
    const capture = makeCapture([makeElement({ scrollWidth: 100 + MIN_OVERFLOW_PX + 1, clientWidth: 100 })]);
    expect(textOverflowDetector.detect(capture)).toHaveLength(1);
  });

  it('produces zero detections for a clean h3 with no overflow', () => {
    const capture = makeCapture([makeElement({ scrollWidth: 100, clientWidth: 100 })]);
    expect(textOverflowDetector.detect(capture)).toHaveLength(0);
  });

  it('ignores non-h3 elements', () => {
    const capture = makeCapture([makeElement({ selector: 'img[alt="X"]', scrollWidth: 500, clientWidth: 100 })]);
    expect(textOverflowDetector.detect(capture)).toHaveLength(0);
  });

  it('does not flag geometry overflow that is clipped (overflow: hidden), since the content never visually escapes its box', () => {
    const capture = makeCapture([
      makeElement({ scrollWidth: 200, clientWidth: 100, computedStyle: { flexWrap: 'nowrap', overflow: 'hidden' } }),
    ]);
    expect(textOverflowDetector.detect(capture)).toHaveLength(0);
  });
});
