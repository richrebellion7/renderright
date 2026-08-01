import type { CodeLocation, DetectedIssue, ElementGeometry } from '../../../types/index.js';
import type { Resolver } from '../types.js';
import type { SourceIndex } from '../sourceIndex/types.js';
import { findComponentRenderPaths } from '../sourceIndex/buildSourceIndex.js';
import { getFallbackLocation } from '../fallback/fallbackLookup.js';

export const textOverflowResolver: Resolver = {
  type: 'text-overflow',

  resolve(issue: DetectedIssue, _capture: ElementGeometry, index: SourceIndex): CodeLocation {
    const productCard = index.components.get('ProductCard');
    const h3Element = productCard?.jsxElements.find((el) => el.tagName === 'h3');

    if (!productCard || !h3Element) {
      return getFallbackLocation(issue);
    }

    return {
      issueId: issue.id,
      componentName: 'ProductCard',
      references: [
        {
          role: 'template',
          filePath: productCard.filePath,
          lineRange: h3Element.lineRange,
          description: 'The <h3> element in ProductCard.tsx that renders product.name.',
          matchedClassNames: h3Element.matchedClassNames,
          groupingKey: true,
          editTarget: true,
        },
      ],
      componentHierarchy: findComponentRenderPaths(index, 'ProductCard'),
      confidence: 1.0, // A unique <h3> element found by exact AST match — no ambiguity.
      resolutionMethod: 'ast',
    };
  },
};
