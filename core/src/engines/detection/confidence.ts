/**
 * Detection confidence tuning shared by every overflow-based detector (textOverflow.ts,
 * horizontalOverflow.ts). Two constants, two different units, deliberately not merged
 * into one:
 *
 * - MIN_OVERFLOW_PX is an absolute pixel value: a noise floor. Sub-pixel/rounding jitter
 *   from font rendering and layout can produce a 1-2px "overflow" on elements that are
 *   not actually broken, regardless of how large or small the element is — the noise
 *   itself doesn't scale with element size, so an absolute floor is the right tool for
 *   filtering it out.
 * - CONFIDENCE_SATURATION_RATIO is relative: how severe an overflow is depends on how
 *   large it is relative to the element's own width, not on some fixed pixel count. A
 *   50px overflow is dramatic on a 100px-wide element and barely noticeable on a
 *   1000px-wide one — severity is inherently scale-relative, so a ratio is the right
 *   tool for scaling it.
 *
 * Conflating these into a single constant would make the noise floor scale incorrectly
 * with element size, or make severity scaling insensitive to element size — both wrong.
 */

/** Overflow at or below this many pixels is treated as rendering noise, not a real defect. */
export const MIN_OVERFLOW_PX = 2;

/**
 * The overflow-to-clientWidth ratio at which confidence saturates to 1.0. Ratios at or
 * beyond this are maximally confident; ratios between 0 and this scale linearly down to
 * BASELINE_CONFIDENCE.
 */
export const CONFIDENCE_SATURATION_RATIO = 0.5;

/** Confidence assigned to a detection that has only just cleared the noise floor. */
const BASELINE_CONFIDENCE = 0.5;

/**
 * Scales a measured overflow ratio into a confidence score in [BASELINE_CONFIDENCE, 1].
 * Ratios at or beyond `saturationRatio` are treated as maximally confident (1.0); ratios
 * between 0 and `saturationRatio` scale linearly. Deterministic — no randomness, no I/O.
 */
export function confidenceFromOverflowRatio(ratio: number, saturationRatio: number): number {
  const clamped = Math.min(Math.max(ratio, 0) / saturationRatio, 1);
  return BASELINE_CONFIDENCE + clamped * (1 - BASELINE_CONFIDENCE);
}
