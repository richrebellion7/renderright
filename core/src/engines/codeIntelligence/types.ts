import type { CodeLocation, DetectedIssue, ElementGeometry } from '../../types/index.js';
import type { SourceIndex } from './sourceIndex/types.js';

/**
 * A single, self-contained AST-based resolution rule for exactly one DetectedIssue
 * type. Local to the CodeIntelligence engine — mirrors Detection's Detector interface.
 */
export interface Resolver {
  type: DetectedIssue['type'];
  resolve(issue: DetectedIssue, capture: ElementGeometry, index: SourceIndex): CodeLocation;
}
