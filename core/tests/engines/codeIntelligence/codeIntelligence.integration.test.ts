import { beforeAll, describe, expect, it } from 'vitest';
import { captureBaseline } from '../../../src/engines/screenshot/index.js';
import { detectIssues } from '../../../src/engines/detection/index.js';
import { locateAll } from '../../../src/engines/codeIntelligence/index.js';
import { planRepairs } from '../../../src/engines/detection/planner.js';
import type { CodeLocation, DetectedIssue, LocationResolutionResult } from '../../../src/types/index.js';

let issues: DetectedIssue[];
let resolvedResults: Extract<LocationResolutionResult, { status: 'resolved' }>[];
let locationsByIssueId: Map<string, CodeLocation>;

beforeAll(async () => {
  const captures = await captureBaseline();
  issues = await detectIssues(captures);

  // The real batch entrypoint (Milestone 6): resolves every real observation in one
  // pass, not just one representative issue per type.
  const results = await locateAll(issues, captures);
  resolvedResults = results.filter((result) => result.status === 'resolved');

  locationsByIssueId = new Map(resolvedResults.map((result) => [result.issueId, result.codeLocation]));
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
      expect(dataRef?.groupingKey).toBe(false);
      expect(dataRef?.editTarget).toBe(true);

      const templateRef = location.references.find((r) => r.role === 'template');
      expect(templateRef?.filePath).toBe('playground/src/components/ProductCard.tsx');
      expect(templateRef?.matchedClassNames).toEqual(['w-full', 'h-48', 'object-cover', 'rounded-t-lg']);
      expect(templateRef?.groupingKey).toBe(true);
      expect(templateRef?.editTarget).toBe(false);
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

  it('marks exactly one reference per CodeLocation as groupingKey and exactly one as editTarget', () => {
    expect(resolvedResults.length).toBeGreaterThan(0);
    for (const result of resolvedResults) {
      expect(result.codeLocation.references.filter((r) => r.groupingKey), result.issueId).toHaveLength(1);
      expect(result.codeLocation.references.filter((r) => r.editTarget), result.issueId).toHaveLength(1);
    }
  });
});

describe('Planning engine — real integration against the live Playground (Milestone 6)', () => {
  it('correlates all 8 real observations into exactly 3 groups, with correct membership and zero conflicts', async () => {
    const plan = await planRepairs(issues, resolvedResults);

    expect(plan.groups).toHaveLength(3);
    expect(plan.conflicts).toEqual([]);

    const membershipByType = new Map<DetectedIssue['type'], number>();
    for (const group of plan.groups) {
      const memberIssue = issues.find((issue) => issue.id === group.issueIds[0]);
      membershipByType.set(memberIssue!.type, group.issueIds.length);
    }

    expect(membershipByType.get('missing-image')).toBe(2);
    expect(membershipByType.get('text-overflow')).toBe(4);
    expect(membershipByType.get('horizontal-overflow')).toBe(2);

    expect(plan.repairOrder).toHaveLength(3);
    expect(new Set(plan.repairOrder).size).toBe(3);
  });

  it('produces an identical repairOrder across repeated runs (determinism proof)', async () => {
    const planA = await planRepairs(issues, resolvedResults);
    const planB = await planRepairs(issues, resolvedResults);

    expect(planB.repairOrder).toEqual(planA.repairOrder);
    expect(planB.groups.map((g) => g.id).sort()).toEqual(planA.groups.map((g) => g.id).sort());
  });

  it("reflects both of FeatureBadges' real render paths in its hypothesizedRootCause", async () => {
    const plan = await planRepairs(issues, resolvedResults);
    const horizontalOverflowGroup = plan.groups.find((group) => group.codeLocation.componentName === 'FeatureBadges');

    expect(horizontalOverflowGroup).toBeDefined();
    expect(horizontalOverflowGroup?.hypothesizedRootCause).toContain('Home');
    expect(horizontalOverflowGroup?.hypothesizedRootCause).toContain('Products');
    expect(horizontalOverflowGroup?.observationSummary.observationCount).toBe(2);
    expect(horizontalOverflowGroup?.observationSummary.affectedViewports).toEqual(['mobile']);
  });
});
