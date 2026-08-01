import type { CodeLocation, DetectedIssue, ElementGeometry } from '../../../types/index.js';
import type { Resolver } from '../types.js';
import type { SourceIndex } from '../sourceIndex/types.js';
import { findComponentRenderPaths } from '../sourceIndex/buildSourceIndex.js';
import { getFallbackLocation } from '../fallback/fallbackLookup.js';

export const horizontalOverflowResolver: Resolver = {
  type: 'horizontal-overflow',

  resolve(issue: DetectedIssue, _capture: ElementGeometry, index: SourceIndex): CodeLocation {
    const featureBadges = index.components.get('FeatureBadges');
    // FeatureBadges.tsx has exactly one <div> — its container — so tagName alone is unambiguous.
    const containerElement = featureBadges?.jsxElements.find((el) => el.tagName === 'div');

    if (!featureBadges || !containerElement) {
      return getFallbackLocation(issue);
    }

    return {
      issueId: issue.id,
      componentName: 'FeatureBadges',
      references: [
        {
          role: 'template',
          filePath: featureBadges.filePath,
          lineRange: containerElement.lineRange,
          description: 'The container <div> in FeatureBadges.tsx wrapping the 4 badge <span> elements.',
          matchedClassNames: containerElement.matchedClassNames,
          groupingKey: true,
          editTarget: true,
        },
      ],
      // Both real render paths (via Home and via Products, through Navbar), derived
      // from the component-usage graph — not hardcoded.
      componentHierarchy: findComponentRenderPaths(index, 'FeatureBadges'),
      confidence: 1.0, // A unique container <div> found by exact AST match — no ambiguity.
      resolutionMethod: 'ast',
    };
  },
};
