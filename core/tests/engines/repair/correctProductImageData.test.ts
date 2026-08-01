import { describe, expect, it } from 'vitest';
import { correctProductImageDataStrategy } from '../../../src/engines/repair/strategies/correctProductImageData.js';
import { makeCodeLocation, makeGroup, makeReference } from './testFixtures.js';

const PRODUCTS_DATA_FILE = 'playground/src/data/products.ts';
const PRODUCT_CARD_FILE = 'playground/src/components/ProductCard.tsx';

// Line 37 is the desk-lamp product's real, currently-broken imageUrl line in the real
// playground/src/data/products.ts (confirmed by Code Intelligence's own resolver test).
function makeMissingImageGroup(lineRange: [number, number] = [37, 37]) {
  return makeGroup({
    codeLocation: makeCodeLocation({
      componentName: 'ProductCard',
      references: [
        makeReference({
          role: 'data',
          filePath: PRODUCTS_DATA_FILE,
          lineRange,
          description: 'The literal imageUrl value "/images/desk-lamp-walnut.svg" in the products data array.',
          groupingKey: false,
          editTarget: true,
        }),
        makeReference({
          role: 'template',
          filePath: PRODUCT_CARD_FILE,
          lineRange: [11, 15],
          description: 'The <img> element in ProductCard.tsx that renders product.imageUrl.',
          matchedClassNames: ['w-full', 'h-48', 'object-cover', 'rounded-t-lg'],
          groupingKey: true,
          editTarget: false,
        }),
      ],
    }),
  });
}

describe('correctProductImageDataStrategy.matches', () => {
  it('matches a group whose editTarget is the data reference in products.ts', () => {
    expect(correctProductImageDataStrategy.matches(makeMissingImageGroup())).toBe(true);
  });

  it('does not match a group whose editTarget is a template reference (deliberately wrong structural shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        componentName: 'ProductCard',
        references: [
          makeReference({
            role: 'template',
            filePath: PRODUCT_CARD_FILE,
            description: 'The <img> element in ProductCard.tsx that renders product.imageUrl.',
          }),
        ],
      }),
    });

    expect(correctProductImageDataStrategy.matches(group)).toBe(false);
  });

  it('does not match a data reference pointing at a different file (deliberately wrong structural shape)', () => {
    const group = makeGroup({
      codeLocation: makeCodeLocation({
        references: [
          makeReference({
            role: 'data',
            filePath: 'playground/src/data/other.ts',
            groupingKey: false,
            editTarget: true,
          }),
        ],
      }),
    });

    expect(correctProductImageDataStrategy.matches(group)).toBe(false);
  });
});

describe('correctProductImageDataStrategy.generate', () => {
  it('produces a single diff correcting products.ts and creating a matching-pattern SVG placeholder asset', () => {
    const patch = correctProductImageDataStrategy.generate(makeMissingImageGroup());

    expect(patch.strategy).toBe('deterministic');
    expect(patch.confidence).toBe(1.0);
    expect(patch.targetFile).toBe(PRODUCTS_DATA_FILE);
    expect(patch.rootCauseFlag).toBe(true);

    // products.ts correction
    expect(patch.diff).toContain('--- a/playground/src/data/products.ts');
    expect(patch.diff).toContain("-    imageUrl: '/images/desk-lamp-walnut.svg',");
    expect(patch.diff).toContain("+    imageUrl: '/images/desk-lamp.svg',");

    // new asset file, matching the shared structural pattern of every existing product SVG
    expect(patch.diff).toContain('--- /dev/null');
    expect(patch.diff).toContain('+++ b/playground/public/images/desk-lamp.svg');
    expect(patch.diff).toContain('<svg width="400" height="300" viewBox="0 0 400 300"');
    expect(patch.diff).toContain('Minimalist Desk Lamp');
  });

  it('throws a clear error rather than silently producing a wrong patch if the editTarget line does not match a real imageUrl property', () => {
    // Line 1 is real (the file header comment), but has no imageUrl property on it.
    expect(() => correctProductImageDataStrategy.generate(makeMissingImageGroup([1, 1]))).toThrow();
  });
});
