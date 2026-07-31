import { beforeAll, describe, expect, it } from 'vitest';
import { captureBaseline } from '../../../src/engines/screenshot/index.js';
import { detectIssues } from '../../../src/engines/detection/index.js';
import { locateCode } from '../../../src/engines/codeIntelligence/index.js';
import type { CodeLocation, DetectedIssue } from '../../../src/types/index.js';

let issues: DetectedIssue[];
let locationsByIssueId: Map<string, CodeLocation>;

beforeAll(async () => {
  const captures = await captureBaseline();
  issues = await detectIssues(captures);

  locationsByIssueId = new Map();
  for (const issue of issues) {
    // A synthetic single-issue group, bypassing the still-stubbed Planner (which only
    // picks one representative issue per type) so every real observation gets resolved,
    // not just whichever one the stub happens to pick.
    const syntheticGroup = { id: `group-${issue.id}`, issueIds: [issue.id], hypothesizedRootCause: '' };
    const location = await locateCode(syntheticGroup, issues, captures);
    locationsByIssueId.set(issue.id, location);
  }
}, 60_000);

describe('Code Intelligence engine — real integration against the live Playground', () => {
  it('resolves every missing-image issue via AST to ProductCard, with data + template references', () => {
    const missingImageIssues = issues.filter((issue) => issue.type === 'missing-image');
    expect(missingImageIssues).toHaveLength(2); // /products only, both viewports

    for (const issue of missingImageIssues) {
      const location = locationsByIssueId.get(issue.id)!;
      expect(location.resolutionMethod).toBe('ast');
      expect(location.componentName).toBe('ProductCard');
      expect(location.confidence).toBe(1.0);
      expect(location.references).toHaveLength(2);

      const dataRef = location.references.find((r) => r.role === 'data');
      expect(dataRef?.filePath).toBe('playground/src/data/products.ts');
      expect(dataRef?.description).toContain('desk-lamp-walnut.svg');

      const templateRef = location.references.find((r) => r.role === 'template');
      expect(templateRef?.filePath).toBe('playground/src/components/ProductCard.tsx');
      expect(templateRef?.matchedClassNames).toEqual(['w-full', 'h-48', 'object-cover', 'rounded-t-lg']);
    }
  });

  it("resolves every text-overflow issue via AST to ProductCard's <h3>", () => {
    const textOverflowIssues = issues.filter((issue) => issue.type === 'text-overflow');
    expect(textOverflowIssues).toHaveLength(4); // both routes, both viewports

    for (const issue of textOverflowIssues) {
      const location = locationsByIssueId.get(issue.id)!;
      expect(location.resolutionMethod).toBe('ast');
      expect(location.componentName).toBe('ProductCard');
      expect(location.references).toHaveLength(1);
      expect(location.references[0].filePath).toBe('playground/src/components/ProductCard.tsx');
      expect(location.references[0].matchedClassNames).toContain('whitespace-nowrap');
    }
  });

  it('resolves every horizontal-overflow issue via AST to FeatureBadges, with both real render paths', () => {
    const horizontalOverflowIssues = issues.filter((issue) => issue.type === 'horizontal-overflow');
    expect(horizontalOverflowIssues).toHaveLength(2); // both routes, mobile only

    for (const issue of horizontalOverflowIssues) {
      const location = locationsByIssueId.get(issue.id)!;
      expect(location.resolutionMethod).toBe('ast');
      expect(location.componentName).toBe('FeatureBadges');
      expect(location.references).toHaveLength(1);
      expect(location.references[0].filePath).toBe('playground/src/components/FeatureBadges.tsx');
      expect(location.references[0].matchedClassNames).toEqual(['flex', 'gap-2', 'px-4', 'py-2']);

      const asNames = location.componentHierarchy.map((path) => path.map((entry) => entry.componentName));
      expect(asNames).toContainEqual(['Home', 'Navbar', 'FeatureBadges']);
      expect(asNames).toContainEqual(['Products', 'Navbar', 'FeatureBadges']);
    }
  });

  it('resolves all 4 real text-overflow observations to identical CodeLocation output, aside from issueId', () => {
    // Cross-observation consistency requirement. CodeLocation.issueId is, by its own
    // type's design, unique per issue — a literal whole-object comparison could never
    // pass across 4 different issues. "Byte-identical" is read here as "the resolution
    // itself — componentName, references, hierarchy, confidence, method — is identical",
    // which is what's actually being asserted: the resolver's AST lookup is consistent
    // regardless of which route/viewport observation triggered it, not that 4 distinct
    // issue ids happen to collide.
    const textOverflowIssues = issues.filter((issue) => issue.type === 'text-overflow');
    expect(textOverflowIssues).toHaveLength(4);

    const normalized = textOverflowIssues.map((issue) => {
      const { issueId: _issueId, ...rest } = locationsByIssueId.get(issue.id)!;
      return rest;
    });

    for (const location of normalized) {
      expect(location).toEqual(normalized[0]);
    }
  });

  it('never engages the fallback path against the known-good Playground', () => {
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(locationsByIssueId.get(issue.id)?.resolutionMethod, `issue ${issue.id}`).toBe('ast');
    }
  });
});
