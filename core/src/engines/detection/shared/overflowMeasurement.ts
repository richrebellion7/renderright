/** The result of measuring how far an element's content overflows its own box. */
export interface OverflowMeasurement {
  scrollWidth: number;
  clientWidth: number;
  overflowPx: number;
  overflowRatio: number;
}

/**
 * Measures how far an element's content overflows its own box. `overflowRatio` is
 * relative to `clientWidth` so severity scales with the element's own size rather than
 * an absolute pixel count (see confidence.ts for why the noise floor and severity
 * scaling deliberately use different units). Guards against clientWidth === 0 so the
 * ratio never becomes Infinity/NaN.
 *
 * Shared by every overflow-based detector (textOverflow.ts, horizontalOverflow.ts) so
 * the overflow math is defined exactly once.
 */
export function measureOverflow(scrollWidth: number, clientWidth: number): OverflowMeasurement {
  const overflowPx = scrollWidth - clientWidth;
  const overflowRatio = clientWidth > 0 ? overflowPx / clientWidth : 0;
  return { scrollWidth, clientWidth, overflowPx, overflowRatio };
}

/** True when a measured overflow exceeds the absolute pixel noise floor. */
export function exceedsNoiseFloor(measurement: OverflowMeasurement, minOverflowPx: number): boolean {
  return measurement.overflowPx > minOverflowPx;
}
