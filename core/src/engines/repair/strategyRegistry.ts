import type { RepairStrategy } from './types.js';
import { correctProductImageDataStrategy } from './strategies/correctProductImageData.js';
import { addTextOverflowHandlingStrategy } from './strategies/addTextOverflowHandling.js';
import { addFlexWrapStrategy } from './strategies/addFlexWrap.js';

/**
 * Every real RepairStrategy this milestone implements, in precedence order. Ambiguity
 * among multiple valid strategies is resolved by this array's order at registration
 * time, not runtime selection (D7) — today each known defect type has exactly one
 * registered strategy, so no real precedence conflict exists yet, but repair/index.ts
 * iterates this generically (no per-type branching), so adding a future
 * higher-precedence strategy requires only a new file plus one new entry here, ordered
 * before whichever strategy it should take priority over.
 */
export const strategyRegistry: RepairStrategy[] = [
  correctProductImageDataStrategy,
  addTextOverflowHandlingStrategy,
  addFlexWrapStrategy,
];
