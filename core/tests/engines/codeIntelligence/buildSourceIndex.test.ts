import { describe, expect, it } from 'vitest';
import { buildSourceIndex, findComponentRenderPaths } from '../../../src/engines/codeIntelligence/sourceIndex/buildSourceIndex.js';

// Parses the real Playground source directly — no browser, no dev server needed.
const index = buildSourceIndex();

describe('buildSourceIndex — component registry', () => {
  it('registers every known default-exported component with its real file path', () => {
    expect(index.components.get('ProductCard')?.filePath).toBe('playground/src/components/ProductCard.tsx');
    expect(index.components.get('FeatureBadges')?.filePath).toBe('playground/src/components/FeatureBadges.tsx');
    expect(index.components.get('Navbar')?.filePath).toBe('playground/src/components/Navbar.tsx');
    expect(index.components.get('Home')?.filePath).toBe('playground/src/pages/Home.tsx');
    expect(index.components.get('Products')?.filePath).toBe('playground/src/pages/Products.tsx');
    expect(index.components.get('ProductGrid')?.filePath).toBe('playground/src/components/ProductGrid.tsx');
  });

  it('does not register main.tsx (no default-exported function component)', () => {
    expect([...index.components.values()].some((c) => c.filePath.endsWith('main.tsx'))).toBe(false);
  });

  it('identifies Home and Products as the page-level entry points', () => {
    expect(index.pageComponentNames.sort()).toEqual(['Home', 'Products']);
  });
});

describe('buildSourceIndex — JSX element index', () => {
  it('finds ProductCard.tsx\'s <h3> at its real line with its real classes', () => {
    const h3 = index.components.get('ProductCard')?.jsxElements.find((el) => el.tagName === 'h3');
    expect(h3).toBeDefined();
    expect(h3?.lineRange).toEqual([18, 18]);
    expect(h3?.matchedClassNames).toEqual(['whitespace-nowrap', 'text-base', 'font-semibold', 'text-neutral-900']);
  });

  it('finds ProductCard.tsx\'s <img> at its real line with its real classes', () => {
    const img = index.components.get('ProductCard')?.jsxElements.find((el) => el.tagName === 'img');
    expect(img).toBeDefined();
    expect(img?.lineRange).toEqual([11, 15]);
    expect(img?.matchedClassNames).toEqual(['w-full', 'h-48', 'object-cover', 'rounded-t-lg']);
  });

  it('finds FeatureBadges.tsx\'s container <div> at its real line with its real classes', () => {
    const container = index.components.get('FeatureBadges')?.jsxElements.find((el) => el.tagName === 'div');
    expect(container).toBeDefined();
    expect(container?.lineRange).toEqual([6, 15]);
    expect(container?.matchedClassNames).toEqual(['flex', 'gap-2', 'px-4', 'py-2']);
  });
});

describe('buildSourceIndex — component-usage graph', () => {
  it('identifies Navbar as rendering FeatureBadges', () => {
    expect(index.components.get('Navbar')?.usesComponents).toContain('FeatureBadges');
  });

  it('identifies both Home and Products as rendering Navbar', () => {
    expect(index.components.get('Home')?.usesComponents).toContain('Navbar');
    expect(index.components.get('Products')?.usesComponents).toContain('Navbar');
  });

  it('identifies both Home and Products as rendering ProductGrid, and ProductGrid as rendering ProductCard', () => {
    expect(index.components.get('Home')?.usesComponents).toContain('ProductGrid');
    expect(index.components.get('Products')?.usesComponents).toContain('ProductGrid');
    expect(index.components.get('ProductGrid')?.usesComponents).toContain('ProductCard');
  });
});

describe('findComponentRenderPaths', () => {
  it('finds both real render paths to FeatureBadges, via Home and via Products, both through Navbar', () => {
    const paths = findComponentRenderPaths(index, 'FeatureBadges');
    const asNames = paths.map((path) => path.map((entry) => entry.componentName));

    expect(paths).toHaveLength(2);
    expect(asNames).toContainEqual(['Home', 'Navbar', 'FeatureBadges']);
    expect(asNames).toContainEqual(['Products', 'Navbar', 'FeatureBadges']);
  });

  it('finds both real render paths to ProductCard, via Home and via Products, both through ProductGrid', () => {
    const paths = findComponentRenderPaths(index, 'ProductCard');
    const asNames = paths.map((path) => path.map((entry) => entry.componentName));

    expect(paths).toHaveLength(2);
    expect(asNames).toContainEqual(['Home', 'ProductGrid', 'ProductCard']);
    expect(asNames).toContainEqual(['Products', 'ProductGrid', 'ProductCard']);
  });

  it('returns an empty array for a component with no render path from any page', () => {
    expect(findComponentRenderPaths(index, 'NoSuchComponent')).toEqual([]);
  });
});
