import { describe, expect, it } from 'vitest';
import { missingImageResolver } from '../../../src/engines/codeIntelligence/resolvers/missingImage.js';
import { makeElementGeometry, makeIssue, makeMockSourceIndex } from './testFixtures.js';

describe('missingImageResolver', () => {
  it('resolves both the data and template references via AST for a real product src', () => {
    const issue = makeIssue({ type: 'missing-image' });
    const capture = makeElementGeometry({ src: '/images/desk-lamp-walnut.svg', naturalWidth: 0, naturalHeight: 0 });
    const index = makeMockSourceIndex();

    const location = missingImageResolver.resolve(issue, capture, index);

    expect(location.issueId).toBe(issue.id);
    expect(location.componentName).toBe('ProductCard');
    expect(location.resolutionMethod).toBe('ast');
    expect(location.confidence).toBe(1.0);
    expect(location.references).toHaveLength(2);

    const dataRef = location.references.find((r) => r.role === 'data');
    expect(dataRef?.filePath).toBe('playground/src/data/products.ts');
    expect(dataRef?.lineRange).toEqual([37, 37]); // real line in the real products.ts
    expect(dataRef?.groupingKey).toBe(false);
    expect(dataRef?.editTarget).toBe(true);

    const templateRef = location.references.find((r) => r.role === 'template');
    expect(templateRef?.filePath).toBe('playground/src/components/ProductCard.tsx');
    expect(templateRef?.lineRange).toEqual([11, 15]);
    expect(templateRef?.matchedClassNames).toEqual(['w-full', 'h-48', 'object-cover', 'rounded-t-lg']);
    expect(templateRef?.groupingKey).toBe(true);
    expect(templateRef?.editTarget).toBe(false);

    // Exactly one reference per CodeLocation must be groupingKey: true, and exactly one
    // (here, a different one) must be editTarget: true (Milestone 7, D1).
    expect(location.references.filter((r) => r.groupingKey)).toHaveLength(1);
    expect(location.references.filter((r) => r.editTarget)).toHaveLength(1);

    expect(location.componentHierarchy.map((p) => p.map((e) => e.componentName))).toEqual(
      expect.arrayContaining([
        ['Home', 'ProductGrid', 'ProductCard'],
        ['Products', 'ProductGrid', 'ProductCard'],
      ]),
    );
  });

  it('falls back when the src value has no match in products.ts', () => {
    const issue = makeIssue({ id: 'issue-fallback-1', type: 'missing-image' });
    const capture = makeElementGeometry({ src: '/images/this-does-not-exist-anywhere.svg' });
    const index = makeMockSourceIndex();

    const location = missingImageResolver.resolve(issue, capture, index);

    expect(location.issueId).toBe('issue-fallback-1');
    expect(location.resolutionMethod).toBe('fallback-lookup');
    expect(location.confidence).toBeLessThan(1.0);
  });

  it('falls back when the capture has no src value at all', () => {
    const issue = makeIssue({ id: 'issue-fallback-2', type: 'missing-image' });
    const capture = makeElementGeometry({ src: undefined });
    const index = makeMockSourceIndex();

    const location = missingImageResolver.resolve(issue, capture, index);

    expect(location.resolutionMethod).toBe('fallback-lookup');
  });

  it('falls back when ProductCard is missing from the source index', () => {
    const issue = makeIssue({ id: 'issue-fallback-3', type: 'missing-image' });
    const capture = makeElementGeometry({ src: '/images/desk-lamp-walnut.svg' });
    const index = makeMockSourceIndex({ ProductCard: null });

    const location = missingImageResolver.resolve(issue, capture, index);

    expect(location.resolutionMethod).toBe('fallback-lookup');
  });
});
