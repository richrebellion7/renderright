import { describe, expect, it } from 'vitest';
import { addTextOverflowHandlingStrategy } from '../../../src/engines/repair/strategies/addTextOverflowHandling.js';
import { makeCodeLocation, makeGroup, makeReference } from './testFixtures.js';

const PRODUCT_CARD_FILE = 'playground/src/components/ProductCard.tsx';
const FEATURE_BADGES_FILE = 'playground/src/components/FeatureBadges.tsx';

function makeTextOverflowGroup() {
  return makeGroup({
    codeLocation: makeCodeLocation({
      componentName: 'ProductCard',
      references: [
        makeReference({
          role: 'template',
          filePath: PRODUCT_CARD_FILE,
          lineRange: [18, 18],
          description: 'The <h3> element in ProductCard.tsx that renders product.name.',
          matchedClassNames: ['whitespace-nowrap', 'text-base', 'font-semibold', 'text-neutral-900'],
        }),
      ],
    }),
  });
}

describe('addTextOverflowHandlingStrategy.matches', () => {
  it('matches a group whose editTarget is the <h3> template reference in ProductCard.tsx', () => {
    expect(addTextOverflowHandlingStrategy.matches(makeTextOverflowGroup())).toBe(true);
  });

  it('does not match a group targeting a different file (deliberately wrong structural shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        componentName: 'FeatureBadges',
        references: [
          makeReference({
            role: 'template',
            filePath: FEATURE_BADGES_FILE,
            description: 'The container <div> in FeatureBadges.tsx wrapping the 4 badge <span> elements.',
          }),
        ],
      }),
    });

    expect(addTextOverflowHandlingStrategy.matches(group)).toBe(false);
  });

  it('does not match a group whose editTarget is a data reference, not a template (missing-image shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [
          makeReference({
            role: 'data',
            filePath: 'playground/src/data/products.ts',
            description: 'The literal imageUrl value "/images/x.svg" in the products data array.',
            groupingKey: false,
            editTarget: true,
          }),
        ],
      }),
    });

    expect(addTextOverflowHandlingStrategy.matches(group)).toBe(false);
  });

  it('does not match a template reference in ProductCard.tsx that is not the <h3> (deliberately wrong shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [
          makeReference({
            role: 'template',
            filePath: PRODUCT_CARD_FILE,
            description: 'The <img> element in ProductCard.tsx that renders product.imageUrl.',
          }),
        ],
      }),
    });

    expect(addTextOverflowHandlingStrategy.matches(group)).toBe(false);
  });
});

describe('addTextOverflowHandlingStrategy.generate', () => {
  it('adds "truncate" to the real <h3> className, preserving every existing class and formatting', () => {
    const patch = addTextOverflowHandlingStrategy.generate(makeTextOverflowGroup());

    expect(patch.strategy).toBe('deterministic');
    expect(patch.confidence).toBe(1.0);
    expect(patch.targetFile).toBe(PRODUCT_CARD_FILE);
    expect(patch.rootCauseFlag).toBe(true);

    expect(patch.diff).toContain('--- a/playground/src/components/ProductCard.tsx');
    expect(patch.diff).toContain(
      '-          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900">{product.name}</h3>',
    );
    expect(patch.diff).toContain(
      '+          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900 truncate">{product.name}</h3>',
    );
  });

  it('is idempotent — does not duplicate "truncate" if applied conceptually twice is out of scope, but never drops existing classes', () => {
    const patch = addTextOverflowHandlingStrategy.generate(makeTextOverflowGroup());
    const addedLine = patch.diff.split('\n').find((line) => line.startsWith('+') && line.includes('<h3'));
    expect(addedLine).toContain('whitespace-nowrap');
    expect(addedLine).toContain('text-base');
    expect(addedLine).toContain('font-semibold');
    expect(addedLine).toContain('text-neutral-900');
    expect(addedLine).toContain('truncate');
  });
});
