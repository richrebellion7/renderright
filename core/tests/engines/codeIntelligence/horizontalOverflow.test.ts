import { describe, expect, it } from 'vitest';
import { horizontalOverflowResolver } from '../../../src/engines/codeIntelligence/resolvers/horizontalOverflow.js';
import { makeElementGeometry, makeIssue, makeMockSourceIndex } from './testFixtures.js';

describe('horizontalOverflowResolver', () => {
  it('resolves the container <div> template reference via AST, with both real hierarchy paths', () => {
    const issue = makeIssue({
      type: 'horizontal-overflow',
      route: '/products',
      viewport: 'mobile',
      elementSelector: 'div.flex.gap-2.px-4.py-2',
    });
    const capture = makeElementGeometry({ selector: issue.elementSelector, scrollWidth: 489, clientWidth: 390 });
    const index = makeMockSourceIndex();

    const location = horizontalOverflowResolver.resolve(issue, capture, index);

    expect(location.issueId).toBe(issue.id);
    expect(location.componentName).toBe('FeatureBadges');
    expect(location.resolutionMethod).toBe('ast');
    expect(location.confidence).toBe(1.0);
    expect(location.references).toHaveLength(1);
    expect(location.references[0]).toEqual({
      role: 'template',
      filePath: 'playground/src/components/FeatureBadges.tsx',
      lineRange: [6, 15],
      description: 'The container <div> in FeatureBadges.tsx wrapping the 4 badge <span> elements.',
      matchedClassNames: ['flex', 'gap-2', 'px-4', 'py-2'],
      groupingKey: true,
      editTarget: true,
    });

    // The two-path hierarchy requirement, specifically.
    expect(location.componentHierarchy).toHaveLength(2);
    const asNames = location.componentHierarchy.map((path) => path.map((entry) => entry.componentName));
    expect(asNames).toContainEqual(['Home', 'Navbar', 'FeatureBadges']);
    expect(asNames).toContainEqual(['Products', 'Navbar', 'FeatureBadges']);
  });

  it('falls back when FeatureBadges has no <div> element', () => {
    const issue = makeIssue({ id: 'issue-fallback-1', type: 'horizontal-overflow' });
    const index = makeMockSourceIndex({
      FeatureBadges: {
        componentName: 'FeatureBadges',
        filePath: 'playground/src/components/FeatureBadges.tsx',
        jsxElements: [], // no container <div>
        usesComponents: [],
      },
    });

    const location = horizontalOverflowResolver.resolve(issue, makeElementGeometry(), index);

    expect(location.resolutionMethod).toBe('fallback-lookup');
    expect(location.confidence).toBeLessThan(1.0);
  });

  it('falls back when FeatureBadges is missing from the source index entirely', () => {
    const issue = makeIssue({ id: 'issue-fallback-2', type: 'horizontal-overflow' });
    const index = makeMockSourceIndex({ FeatureBadges: null });

    const location = horizontalOverflowResolver.resolve(issue, makeElementGeometry(), index);

    expect(location.resolutionMethod).toBe('fallback-lookup');
  });
});
