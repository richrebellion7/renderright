import { describe, expect, it } from 'vitest';
import { textOverflowResolver } from '../../../src/engines/codeIntelligence/resolvers/textOverflow.js';
import { makeElementGeometry, makeIssue, makeMockSourceIndex } from './testFixtures.js';

describe('textOverflowResolver', () => {
  it('resolves the <h3> template reference via AST, with real classes and both hierarchy paths', () => {
    const issue = makeIssue({
      type: 'text-overflow',
      elementSelector: 'h3:has-text("Premium Noise-Cancelling")',
    });
    const capture = makeElementGeometry({ selector: issue.elementSelector, scrollWidth: 480, clientWidth: 286 });
    const index = makeMockSourceIndex();

    const location = textOverflowResolver.resolve(issue, capture, index);

    expect(location.issueId).toBe(issue.id);
    expect(location.componentName).toBe('ProductCard');
    expect(location.resolutionMethod).toBe('ast');
    expect(location.confidence).toBe(1.0);
    expect(location.references).toHaveLength(1);
    expect(location.references[0]).toEqual({
      role: 'template',
      filePath: 'playground/src/components/ProductCard.tsx',
      lineRange: [18, 18],
      description: 'The <h3> element in ProductCard.tsx that renders product.name.',
      matchedClassNames: ['whitespace-nowrap', 'text-base', 'font-semibold', 'text-neutral-900'],
      groupingKey: true,
      editTarget: true,
    });

    expect(location.componentHierarchy.map((p) => p.map((e) => e.componentName))).toEqual(
      expect.arrayContaining([
        ['Home', 'ProductGrid', 'ProductCard'],
        ['Products', 'ProductGrid', 'ProductCard'],
      ]),
    );
  });

  it('produces the exact same reference shape regardless of which observation triggered it', () => {
    const index = makeMockSourceIndex();
    const observations = [
      makeIssue({ id: 'a', route: '/', viewport: 'mobile' }),
      makeIssue({ id: 'b', route: '/', viewport: 'desktop' }),
      makeIssue({ id: 'c', route: '/products', viewport: 'mobile' }),
      makeIssue({ id: 'd', route: '/products', viewport: 'desktop' }),
    ];

    const locations = observations.map((issue) => textOverflowResolver.resolve(issue, makeElementGeometry(), index));
    const withoutIssueId = locations.map(({ issueId: _issueId, ...rest }) => rest);

    // issueId legitimately differs per observation; everything else must not.
    for (const location of withoutIssueId) {
      expect(location).toEqual(withoutIssueId[0]);
    }
  });

  it('falls back when ProductCard has no <h3> element', () => {
    const issue = makeIssue({ id: 'issue-fallback-1', type: 'text-overflow' });
    const index = makeMockSourceIndex({
      ProductCard: {
        componentName: 'ProductCard',
        filePath: 'playground/src/components/ProductCard.tsx',
        jsxElements: [], // no <h3>
        usesComponents: [],
      },
    });

    const location = textOverflowResolver.resolve(issue, makeElementGeometry(), index);

    expect(location.resolutionMethod).toBe('fallback-lookup');
    expect(location.confidence).toBeLessThan(1.0);
  });

  it('falls back when ProductCard is missing from the source index entirely', () => {
    const issue = makeIssue({ id: 'issue-fallback-2', type: 'text-overflow' });
    const index = makeMockSourceIndex({ ProductCard: null });

    const location = textOverflowResolver.resolve(issue, makeElementGeometry(), index);

    expect(location.resolutionMethod).toBe('fallback-lookup');
  });
});
