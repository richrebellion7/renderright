import { beforeAll, describe, expect, it } from 'vitest';
import { captureBaseline } from '../../../src/engines/screenshot/index.js';
import { detectIssues } from '../../../src/engines/detection/index.js';
import type { DetectedIssue } from '../../../src/types/index.js';

let issues: DetectedIssue[];

beforeAll(async () => {
  const captures = await captureBaseline();
  issues = await detectIssues(captures);
}, 60_000);

describe('Detection engine — real integration against the live Playground', () => {
  it('detects the missing-image issue for the desk-lamp product, at every capture where it renders', () => {
    const missingImage = issues.filter((issue) => issue.type === 'missing-image');

    // desk-lamp is index 4 of 6 (not one of Home's first-3 featured), so it only ever
    // renders on /products — at both viewports.
    expect(missingImage).toHaveLength(2);
    for (const issue of missingImage) {
      expect(issue.route).toBe('/products');
      expect(issue.elementSelector).toBe('img[alt="Minimalist Desk Lamp"]');
      expect(issue.confidence).toBe(1.0);
    }
    expect(missingImage.map((issue) => issue.viewport).sort()).toEqual(['desktop', 'mobile']);
  });

  it('detects the text-overflow issue for the headphones product, at every capture where it renders', () => {
    const textOverflow = issues.filter((issue) => issue.type === 'text-overflow');

    // The headphones product is featured on Home (product #2 of 3) AND on /products
    // (full 6), at both viewports.
    expect(textOverflow).toHaveLength(4);
    for (const issue of textOverflow) {
      expect(issue.elementSelector).toContain('Premium Noise-Cancelling');
      // Measured overflow (scrollWidth 480 vs clientWidth 286) saturates confidence to 1.0.
      expect(issue.confidence).toBe(1.0);
    }
    expect(new Set(textOverflow.map((issue) => issue.route))).toEqual(new Set(['/', '/products']));
    expect(new Set(textOverflow.map((issue) => issue.viewport))).toEqual(new Set(['mobile', 'desktop']));
  });

  it('detects horizontal-overflow only at the mobile viewport, never at desktop', () => {
    const horizontalOverflow = issues.filter((issue) => issue.type === 'horizontal-overflow');

    // FeatureBadges renders inside Navbar on every page, but only overflows at mobile
    // width (390px) — confirmed absent at desktop (1440px) for both routes.
    expect(horizontalOverflow).toHaveLength(2);
    for (const issue of horizontalOverflow) {
      expect(issue.viewport).toBe('mobile');
      expect(issue.elementSelector).toBe('div.flex.gap-2.px-4.py-2');
    }
    expect(new Set(horizontalOverflow.map((issue) => issue.route))).toEqual(new Set(['/', '/products']));
    expect(issues.some((issue) => issue.type === 'horizontal-overflow' && issue.viewport === 'desktop')).toBe(false);
  });

  it('produces no false positives on any other element', () => {
    for (const issue of issues) {
      if (issue.type === 'missing-image') {
        expect(issue.elementSelector).toBe('img[alt="Minimalist Desk Lamp"]');
      } else if (issue.type === 'text-overflow') {
        expect(issue.elementSelector).toContain('Premium Noise-Cancelling');
      } else if (issue.type === 'horizontal-overflow') {
        expect(issue.elementSelector).toBe('div.flex.gap-2.px-4.py-2');
      } else {
        throw new Error(`Unexpected DetectedIssue type: ${issue.type}`);
      }
    }
  });

  it('represents exactly the 3 known defect types — with the real per-capture total documented', () => {
    const types = new Set(issues.map((issue) => issue.type));
    expect(types).toEqual(new Set(['missing-image', 'text-overflow', 'horizontal-overflow']));

    // DISCREPANCY, flagged per this milestone's Repository Reality Rule: the prompt's
    // acceptance criteria describe "exactly 3 DetectedIssue objects total". That does
    // not hold once Detection runs against the real Screenshot Engine's full 4-capture
    // output (2 routes x 2 viewports) — each defect recurs once per capture where the
    // affected element actually renders:
    //   - missing-image (desk-lamp):        /products only, both viewports  -> 2
    //   - text-overflow (headphones h3):    both routes, both viewports     -> 4
    //   - horizontal-overflow (FeatureBadges via Navbar): both routes, mobile only -> 2
    // Total: 8, not 3.
    //
    // Detection intentionally does NOT deduplicate across captures: IssueGroup.issueIds
    // is already typed as string[], specifically so a later, real Planning engine can
    // correlate multiple observations of the same root cause into one group. Collapsing
    // that here would duplicate logic that belongs to Planning (explicitly out of scope
    // for this milestone) and would throw away real route/viewport evidence a later
    // milestone may need.
    expect(issues).toHaveLength(8);
  });
});
