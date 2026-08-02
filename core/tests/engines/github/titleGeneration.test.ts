import { describe, expect, it } from 'vitest';
import { generateIssueTitle, generatePrTitle, singleRepairTitle } from '../../../src/engines/github/titleGeneration.js';
import { makeFullyPopulatedVerifiedRepair } from './fixtures.js';
import type { DetectedIssue, VerifiedRepair } from '../../../src/types/index.js';

function repairWithComponent(componentName: string, detectorType: DetectedIssue['type'] = 'text-overflow'): VerifiedRepair {
  const base = makeFullyPopulatedVerifiedRepair();
  return {
    ...base,
    group: { ...base.group, codeLocation: { ...base.group.codeLocation, componentName } },
    verification: {
      ...base.verification,
      perObservationResults: base.verification.perObservationResults.map((o) => ({ ...o, detectorType })),
    },
  };
}

describe('singleRepairTitle', () => {
  it('renders "Fix {label} in {component}" for a text-overflow repair', () => {
    expect(singleRepairTitle(repairWithComponent('ProductCard', 'text-overflow'))).toBe(
      'Fix text overflow in ProductCard',
    );
  });

  it('renders the correct label for missing-image', () => {
    expect(singleRepairTitle(repairWithComponent('ProductCard', 'missing-image'))).toBe(
      'Fix missing image in ProductCard',
    );
  });

  it('renders the correct label for horizontal-overflow', () => {
    expect(singleRepairTitle(repairWithComponent('FeatureBadges', 'horizontal-overflow'))).toBe(
      'Fix horizontal overflow in FeatureBadges',
    );
  });

  it('falls back to a generic label rather than throwing when no observation carries a detector type', () => {
    const base = makeFullyPopulatedVerifiedRepair();
    const repair: VerifiedRepair = { ...base, verification: { ...base.verification, perObservationResults: [] } };
    expect(singleRepairTitle(repair)).toBe(`Fix visual issue in ${repair.group.codeLocation.componentName}`);
  });
});

describe('generatePrTitle', () => {
  it('routes exactly one repair to singleRepairTitle', () => {
    const repair = repairWithComponent('ProductCard', 'text-overflow');
    expect(generatePrTitle([repair])).toBe(singleRepairTitle(repair));
  });

  it('multiple repairs with <= 3 distinct component names: "Fix N visual issues in A, B"', () => {
    const repairs = [repairWithComponent('ProductCard'), repairWithComponent('FeatureBadges'), repairWithComponent('Navbar')];
    expect(generatePrTitle(repairs)).toBe('Fix 3 visual issues in ProductCard, FeatureBadges, Navbar');
  });

  it('deduplicates component names shared by more than one repair', () => {
    const repairs = [repairWithComponent('ProductCard'), repairWithComponent('ProductCard')];
    expect(generatePrTitle(repairs)).toBe('Fix 2 visual issues in ProductCard');
  });

  it('more than 3 distinct component names: "Fix N visual issues across M components"', () => {
    const repairs = [
      repairWithComponent('A'),
      repairWithComponent('B'),
      repairWithComponent('C'),
      repairWithComponent('D'),
    ];
    expect(generatePrTitle(repairs)).toBe('Fix 4 visual issues across 4 components');
  });

  it('counts the repair count separately from the distinct component count when they diverge', () => {
    const repairs = [
      repairWithComponent('A'),
      repairWithComponent('B'),
      repairWithComponent('C'),
      repairWithComponent('D'),
      repairWithComponent('D'),
    ];
    expect(generatePrTitle(repairs)).toBe('Fix 5 visual issues across 4 components');
  });

  it('throws given zero repairs — callers must not invoke this for the issue case', () => {
    expect(() => generatePrTitle([])).toThrow();
  });
});

describe('generateIssueTitle', () => {
  it('renders the issue-case template with the real totalIssuesDetected count', () => {
    expect(generateIssueTitle(8)).toBe('RenderRight: 8 issue(s) detected, none could be safely verified — see details');
  });

  it('reflects a different count faithfully, never hardcoding a specific number', () => {
    expect(generateIssueTitle(3)).toBe('RenderRight: 3 issue(s) detected, none could be safely verified — see details');
  });
});
