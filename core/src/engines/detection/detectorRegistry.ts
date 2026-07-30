import type { Detector } from './types.js';
import { missingImageDetector } from './detectors/missingImage.js';
import { textOverflowDetector } from './detectors/textOverflow.js';
import { horizontalOverflowDetector } from './detectors/horizontalOverflow.js';

/**
 * Every real Detector this milestone implements. Adding a future detector requires only
 * a new file under detectors/ plus one new entry here — no changes to index.ts, which
 * iterates this array generically.
 */
export const detectorRegistry: Detector[] = [missingImageDetector, textOverflowDetector, horizontalOverflowDetector];
