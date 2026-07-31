import type { ComponentDefinition, JsxElementRecord, SourceIndex } from '../../../src/engines/codeIntelligence/sourceIndex/types.js';
import type { DetectedIssue, ElementGeometry } from '../../../src/types/index.js';

function jsxEl(overrides: Partial<JsxElementRecord> = {}): JsxElementRecord {
  return { tagName: 'div', className: null, matchedClassNames: [], lineRange: [1, 1], ...overrides };
}

function component(overrides: Partial<ComponentDefinition> = {}): ComponentDefinition {
  return {
    componentName: 'X',
    filePath: 'playground/src/components/X.tsx',
    jsxElements: [],
    usesComponents: [],
    ...overrides,
  };
}

/** A mock SourceIndex mirroring the real Playground's structure, for resolver unit tests. */
export function makeMockSourceIndex(overrides: Partial<Record<string, ComponentDefinition | null>> = {}): SourceIndex {
  const base: Record<string, ComponentDefinition> = {
    ProductCard: component({
      componentName: 'ProductCard',
      filePath: 'playground/src/components/ProductCard.tsx',
      jsxElements: [
        jsxEl({
          tagName: 'img',
          className: 'w-full h-48 object-cover rounded-t-lg',
          matchedClassNames: ['w-full', 'h-48', 'object-cover', 'rounded-t-lg'],
          lineRange: [11, 15],
        }),
        jsxEl({
          tagName: 'h3',
          className: 'whitespace-nowrap text-base font-semibold text-neutral-900',
          matchedClassNames: ['whitespace-nowrap', 'text-base', 'font-semibold', 'text-neutral-900'],
          lineRange: [18, 18],
        }),
      ],
    }),
    ProductGrid: component({
      componentName: 'ProductGrid',
      filePath: 'playground/src/components/ProductGrid.tsx',
      usesComponents: ['ProductCard'],
    }),
    FeatureBadges: component({
      componentName: 'FeatureBadges',
      filePath: 'playground/src/components/FeatureBadges.tsx',
      jsxElements: [
        jsxEl({
          tagName: 'div',
          className: 'flex gap-2 px-4 py-2',
          matchedClassNames: ['flex', 'gap-2', 'px-4', 'py-2'],
          lineRange: [6, 15],
        }),
      ],
    }),
    Navbar: component({
      componentName: 'Navbar',
      filePath: 'playground/src/components/Navbar.tsx',
      usesComponents: ['FeatureBadges'],
    }),
    Home: component({
      componentName: 'Home',
      filePath: 'playground/src/pages/Home.tsx',
      usesComponents: ['Navbar', 'ProductGrid'],
    }),
    Products: component({
      componentName: 'Products',
      filePath: 'playground/src/pages/Products.tsx',
      usesComponents: ['Navbar', 'ProductGrid'],
    }),
  };

  const components = new Map<string, ComponentDefinition>();
  for (const [name, def] of Object.entries(base)) {
    if (name in overrides) {
      const override = overrides[name];
      if (override) components.set(name, override);
      // override === null means "omit this component entirely"
    } else {
      components.set(name, def);
    }
  }

  return { components, pageComponentNames: ['Home', 'Products'] };
}

export function makeIssue(overrides: Partial<DetectedIssue> = {}): DetectedIssue {
  return {
    id: 'issue-test-1',
    type: 'missing-image',
    route: '/products',
    viewport: 'desktop',
    elementSelector: 'img[alt="Minimalist Desk Lamp"]',
    geometryEvidence: {},
    confidence: 1,
    ...overrides,
  };
}

export function makeElementGeometry(overrides: Partial<ElementGeometry> = {}): ElementGeometry {
  return {
    selector: 'img[alt="Minimalist Desk Lamp"]',
    boundingRect: { x: 0, y: 0, width: 300, height: 200, top: 0, right: 300, bottom: 200, left: 0 },
    scrollWidth: 300,
    clientWidth: 300,
    naturalWidth: 0,
    naturalHeight: 0,
    computedStyle: { flexWrap: 'nowrap', overflow: 'visible' },
    ...overrides,
  };
}
