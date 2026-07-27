// STUB: will be replaced with real geometry-analysis + vision-corroboration logic in a
// later milestone. Derives 3 fixture DetectedIssues from the captures' fixture geometry,
// matching the 3 known Playground defects from Milestone 1.
import type { DetectedIssue, LayoutUnderstanding, RunCapture } from '../../types/index.js';

function findElement(captures: RunCapture[], route: string, viewport: string, selector: string) {
  return captures.find((c) => c.route === route && c.viewport === viewport)?.elements.find(
    (e) => e.selector === selector,
  );
}

/** Fixture multimodal read corroborating the flex-overlap defect's geometry evidence. */
const featureBadgesLayoutUnderstanding: LayoutUnderstanding = {
  summary:
    'The 4 feature badges are rendered on a single row that extends past the right edge of the viewport; ' +
    'the last badge is partially clipped by the browser window rather than wrapping to a second line.',
  spatialRelationships: [
    { subject: 'badge:Free Shipping', relation: 'overflows-right-of', object: 'viewport' },
    { subject: 'badge:Limited Edition', relation: 'overlaps', object: 'badge:Free Shipping' },
  ],
};

/** Analyzes captures and returns the 3 known Playground defects as DetectedIssues. */
export async function detectIssues(captures: RunCapture[]): Promise<DetectedIssue[]> {
  const deskLampImg = findElement(captures, '/products', 'desktop', '[data-product-id="desk-lamp"] img');
  const headphonesTitle = findElement(captures, '/products', 'desktop', '[data-product-id="over-ear-headphones"] h3');
  const featureBadges = findElement(captures, '/products', 'mobile', '.feature-badges-container');

  const issues: DetectedIssue[] = [
    {
      id: 'issue-missing-image-desk-lamp',
      type: 'missing-image',
      route: '/products',
      viewport: 'desktop',
      elementSelector: '[data-product-id="desk-lamp"] img',
      geometryEvidence: {
        naturalWidth: deskLampImg?.naturalWidth ?? 0,
        naturalHeight: deskLampImg?.naturalHeight ?? 0,
      },
      confidence: 0.98,
    },
    {
      id: 'issue-text-overflow-headphones',
      type: 'text-overflow',
      route: '/products',
      viewport: 'desktop',
      elementSelector: '[data-product-id="over-ear-headphones"] h3',
      geometryEvidence: {
        scrollWidth: headphonesTitle?.scrollWidth,
        clientWidth: headphonesTitle?.clientWidth,
      },
      confidence: 0.95,
    },
    {
      id: 'issue-flex-overlap-feature-badges',
      type: 'flex-overlap',
      route: '/products',
      viewport: 'mobile',
      elementSelector: '.feature-badges-container',
      geometryEvidence: {
        scrollWidth: featureBadges?.scrollWidth,
        clientWidth: featureBadges?.clientWidth,
        flexWrap: featureBadges?.computedStyle.flexWrap,
      },
      visionConfirmation: featureBadgesLayoutUnderstanding,
      confidence: 0.9,
    },
  ];

  return issues;
}
