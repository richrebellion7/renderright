import type { ReviewCheck } from './types.js';
import { scopeConsistencyCheck } from './scopeConsistency.js';
import { strategyFieldValidityCheck } from './strategyFieldValidity.js';
import { metadataPlausibilityCheck } from './metadataPlausibility.js';

/**
 * Every real ReviewCheck this milestone implements. Run against every deterministic
 * patch, in order, regardless of issue type (D2) — reviewer.ts iterates this
 * generically, no per-type branching. Adding a future check requires only a new file
 * plus one new entry here.
 */
export const checkRegistry: ReviewCheck[] = [
  scopeConsistencyCheck,
  strategyFieldValidityCheck,
  metadataPlausibilityCheck,
];
