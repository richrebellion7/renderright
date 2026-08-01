import type { CodeLocation, DetectedIssue } from '../../../types/index.js';

// DEFENSIVE SAFETY NET, NOT THE PRIMARY RESOLUTION PATH. Every resolver in this
// milestone resolves against the live AST via the source index; this table only
// engages if that genuinely fails (e.g. the Playground's source has drifted from what
// a resolver expects to find). It's deliberately independent of the source index —
// hardcoded, last-known-good coordinates — so it still works even if buildSourceIndex()
// itself is what failed. Confidence is fixed at 0.3: low enough that nothing downstream
// should treat it as trustworthy as a real AST match, but non-zero because these are
// genuine last-known-good locations, not a pure guess.
const FALLBACK_CONFIDENCE = 0.3;

const FALLBACK_TABLE: Record<DetectedIssue['type'], Omit<CodeLocation, 'issueId'>> = {
  'missing-image': {
    componentName: 'ProductCard',
    references: [
      {
        role: 'data',
        filePath: 'playground/src/data/products.ts',
        lineRange: [10, 53],
        description: 'Fallback: approximate location of the products array in products.ts (AST lookup failed).',
        groupingKey: false,
        editTarget: true,
      },
      {
        role: 'template',
        filePath: 'playground/src/components/ProductCard.tsx',
        lineRange: [11, 15],
        description: 'Fallback: approximate location of the <img> element in ProductCard.tsx (AST lookup failed).',
        matchedClassNames: ['w-full', 'h-48', 'object-cover', 'rounded-t-lg'],
        groupingKey: true,
        editTarget: false,
      },
    ],
    componentHierarchy: [
      [
        { componentName: 'Products', filePath: 'playground/src/pages/Products.tsx' },
        { componentName: 'ProductGrid', filePath: 'playground/src/components/ProductGrid.tsx' },
        { componentName: 'ProductCard', filePath: 'playground/src/components/ProductCard.tsx' },
      ],
    ],
    confidence: FALLBACK_CONFIDENCE,
    resolutionMethod: 'fallback-lookup',
  },
  'text-overflow': {
    componentName: 'ProductCard',
    references: [
      {
        role: 'template',
        filePath: 'playground/src/components/ProductCard.tsx',
        lineRange: [18, 18],
        description: 'Fallback: approximate location of the <h3> element in ProductCard.tsx (AST lookup failed).',
        matchedClassNames: ['whitespace-nowrap', 'text-base', 'font-semibold', 'text-neutral-900'],
        groupingKey: true,
        editTarget: true,
      },
    ],
    componentHierarchy: [
      [
        { componentName: 'Products', filePath: 'playground/src/pages/Products.tsx' },
        { componentName: 'ProductGrid', filePath: 'playground/src/components/ProductGrid.tsx' },
        { componentName: 'ProductCard', filePath: 'playground/src/components/ProductCard.tsx' },
      ],
    ],
    confidence: FALLBACK_CONFIDENCE,
    resolutionMethod: 'fallback-lookup',
  },
  'horizontal-overflow': {
    componentName: 'FeatureBadges',
    references: [
      {
        role: 'template',
        filePath: 'playground/src/components/FeatureBadges.tsx',
        lineRange: [6, 15],
        description: 'Fallback: approximate location of the container <div> in FeatureBadges.tsx (AST lookup failed).',
        matchedClassNames: ['flex', 'gap-2', 'px-4', 'py-2'],
        groupingKey: true,
        editTarget: true,
      },
    ],
    componentHierarchy: [
      [
        { componentName: 'Home', filePath: 'playground/src/pages/Home.tsx' },
        { componentName: 'Navbar', filePath: 'playground/src/components/Navbar.tsx' },
        { componentName: 'FeatureBadges', filePath: 'playground/src/components/FeatureBadges.tsx' },
      ],
      [
        { componentName: 'Products', filePath: 'playground/src/pages/Products.tsx' },
        { componentName: 'Navbar', filePath: 'playground/src/components/Navbar.tsx' },
        { componentName: 'FeatureBadges', filePath: 'playground/src/components/FeatureBadges.tsx' },
      ],
    ],
    confidence: FALLBACK_CONFIDENCE,
    resolutionMethod: 'fallback-lookup',
  },
};

/** Returns the hardcoded last-known-good CodeLocation for an issue's type, stamped with its real issueId. */
export function getFallbackLocation(issue: DetectedIssue): CodeLocation {
  return { issueId: issue.id, ...FALLBACK_TABLE[issue.type] };
}
