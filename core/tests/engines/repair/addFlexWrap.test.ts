import { describe, expect, it } from 'vitest';
import { addFlexWrapStrategy } from '../../../src/engines/repair/strategies/addFlexWrap.js';
import { makeCodeLocation, makeGroup, makeReference } from './testFixtures.js';

const FEATURE_BADGES_FILE = 'playground/src/components/FeatureBadges.tsx';
const PRODUCT_CARD_FILE = 'playground/src/components/ProductCard.tsx';

function makeHorizontalOverflowGroup() {
  return makeGroup({
    codeLocation: makeCodeLocation({
      componentName: 'FeatureBadges',
      references: [
        makeReference({
          role: 'template',
          filePath: FEATURE_BADGES_FILE,
          lineRange: [6, 15],
          description: 'The container <div> in FeatureBadges.tsx wrapping the 4 badge <span> elements.',
          matchedClassNames: ['flex', 'gap-2', 'px-4', 'py-2'],
        }),
      ],
    }),
  });
}

describe('addFlexWrapStrategy.matches', () => {
  it('matches a group whose editTarget is the flex container template reference in FeatureBadges.tsx', () => {
    expect(addFlexWrapStrategy.matches(makeHorizontalOverflowGroup())).toBe(true);
  });

  it('does not match a group targeting a different file (deliberately wrong structural shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        componentName: 'ProductCard',
        references: [
          makeReference({
            role: 'template',
            filePath: PRODUCT_CARD_FILE,
            description: 'The <h3> element in ProductCard.tsx that renders product.name.',
          }),
        ],
      }),
    });

    expect(addFlexWrapStrategy.matches(group)).toBe(false);
  });

  it('does not match a FeatureBadges.tsx reference without the expected flex class (deliberately wrong shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        componentName: 'FeatureBadges',
        references: [
          makeReference({
            role: 'template',
            filePath: FEATURE_BADGES_FILE,
            description: 'Some other element in FeatureBadges.tsx.',
            matchedClassNames: ['rounded-full', 'shadow-sm'], // no 'flex' — not the container
          }),
        ],
      }),
    });

    expect(addFlexWrapStrategy.matches(group)).toBe(false);
  });

  it('does not match a data reference (missing-image shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [
          makeReference({
            role: 'data',
            filePath: 'playground/src/data/products.ts',
            groupingKey: false,
            editTarget: true,
            matchedClassNames: undefined,
          }),
        ],
      }),
    });

    expect(addFlexWrapStrategy.matches(group)).toBe(false);
  });
});

describe('addFlexWrapStrategy.generate', () => {
  it('adds "flex-wrap" to the real container <div> className, preserving every existing class and formatting', () => {
    const patch = addFlexWrapStrategy.generate(makeHorizontalOverflowGroup());

    expect(patch.strategy).toBe('deterministic');
    expect(patch.confidence).toBe(1.0);
    expect(patch.targetFile).toBe(FEATURE_BADGES_FILE);
    expect(patch.rootCauseFlag).toBe(true);

    expect(patch.diff).toContain('--- a/playground/src/components/FeatureBadges.tsx');
    expect(patch.diff).toContain('-    <div className="flex gap-2 px-4 py-2">');
    expect(patch.diff).toContain('+    <div className="flex gap-2 px-4 py-2 flex-wrap">');
  });
});
