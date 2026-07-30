import { describe, expect, it } from 'vitest';
import { MIN_RENDERED_SIZE_PX, missingImageDetector } from '../../../src/engines/detection/detectors/missingImage.js';
import type { ElementGeometry, RunCapture } from '../../../src/types/index.js';

function makeElement(overrides: Partial<ElementGeometry> = {}): ElementGeometry {
  return {
    selector: 'img[alt="Test Product"]',
    boundingRect: { x: 0, y: 0, width: 300, height: 200, top: 0, right: 300, bottom: 200, left: 0 },
    scrollWidth: 300,
    clientWidth: 300,
    naturalWidth: 400,
    naturalHeight: 300,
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

describe('missingImageDetector', () => {
  it('flags a broken image with a normal rendered size', () => {
    const capture = makeCapture([makeElement({ naturalWidth: 0, naturalHeight: 0 })]);
    const issues = missingImageDetector.detect(capture);

    expect(issues).toHaveLength(1);
    expect(issues[0].type).toBe('missing-image');
    expect(issues[0].elementSelector).toBe('img[alt="Test Product"]');
    expect(issues[0].confidence).toBe(1.0);
    expect(issues[0].geometryEvidence).toEqual({
      naturalWidth: 0,
      naturalHeight: 0,
      elementSelector: 'img[alt="Test Product"]',
    });
  });

  it('does not flag a broken image exactly at the size-guard boundary', () => {
    const capture = makeCapture([
      makeElement({
        naturalWidth: 0,
        naturalHeight: 0,
        boundingRect: {
          x: 0,
          y: 0,
          width: MIN_RENDERED_SIZE_PX,
          height: MIN_RENDERED_SIZE_PX,
          top: 0,
          right: MIN_RENDERED_SIZE_PX,
          bottom: MIN_RENDERED_SIZE_PX,
          left: 0,
        },
      }),
    ]);

    expect(missingImageDetector.detect(capture)).toHaveLength(0);
  });

  it('flags a broken image just above the size-guard boundary', () => {
    const size = MIN_RENDERED_SIZE_PX + 1;
    const capture = makeCapture([
      makeElement({
        naturalWidth: 0,
        naturalHeight: 0,
        boundingRect: { x: 0, y: 0, width: size, height: size, top: 0, right: size, bottom: size, left: 0 },
      }),
    ]);

    expect(missingImageDetector.detect(capture)).toHaveLength(1);
  });

  it('does not flag a normally-loaded image', () => {
    const capture = makeCapture([makeElement()]);
    expect(missingImageDetector.detect(capture)).toHaveLength(0);
  });

  it('produces zero detections for a capture with no img elements', () => {
    expect(missingImageDetector.detect(makeCapture([]))).toHaveLength(0);
  });

  it('ignores non-img elements even when naturalWidth is 0', () => {
    const capture = makeCapture([
      makeElement({ selector: 'h3:has-text("Something")', naturalWidth: 0, naturalHeight: 0 }),
    ]);
    expect(missingImageDetector.detect(capture)).toHaveLength(0);
  });
});
