/// <reference lib="dom" />
// This file's code runs inside the browser page, not in the Node process — the DOM lib
// reference above is scoped to just this file so the rest of core/ stays Node-only.
import type { ElementGeometry } from '../../types/index.js';

// The FeatureBadges container has no test-hook attribute (playground/ is never modified),
// so it's identified by its known, literal Tailwind class list instead.
export const FEATURE_BADGES_CONTAINER_SELECTOR = 'div.flex.gap-2.px-4.py-2';

// Scoped deliberately to only the elements the 3 known seeded defects can appear on,
// rather than walking every DOM node: <img> (missing-image), <h3> (text-overflow), and
// the FeatureBadges container + its direct children (flex-overlap). Everything else on
// the page (Navbar text, Hero, Footer, product descriptions/prices/buttons) is outside
// this milestone's detection surface and would just be noise.
//
// Deliberately has no nested named helper functions: esbuild's dev-mode transform (used
// by both tsx and Vitest) wraps named function declarations in a `__name(...)` call that
// only exists at module scope. Playwright's page.evaluate stringifies just this one
// function and re-runs it in an isolated browser context, so any reference to that
// module-scope helper throws "ReferenceError: __name is not defined". Every rect/style
// extraction below is therefore inlined as a plain object-literal expression instead.
/**
 * Runs inside the browser page (via page.evaluate) and returns plain, JSON-serializable
 * ElementGeometry data for every <img>, every <h3>, and the FeatureBadges container plus
 * its direct children. Must not close over anything outside its own function body/params.
 */
export function extractGeometryInPage(containerSelector: string): ElementGeometry[] {
  const results: ElementGeometry[] = [];

  Array.from(document.querySelectorAll('img')).forEach((img) => {
    const r = img.getBoundingClientRect();
    const computed = getComputedStyle(img);
    results.push({
      selector: `img[alt="${img.alt}"]`,
      boundingRect: { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left },
      scrollWidth: img.scrollWidth,
      clientWidth: img.clientWidth,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      computedStyle: { flexWrap: computed.flexWrap, overflow: computed.overflow },
      // The raw attribute, not the `.src` property — `.src` resolves to an absolute
      // URL (e.g. "http://localhost:5173/images/x.svg"), but Code Intelligence needs
      // the literal relative-path string as it appears in source (e.g. products.ts).
      src: img.getAttribute('src') ?? undefined,
    });
  });

  Array.from(document.querySelectorAll('h3')).forEach((h3) => {
    const r = h3.getBoundingClientRect();
    const computed = getComputedStyle(h3);
    const fullText = (h3.textContent ?? '').trim();
    results.push({
      selector: `h3:has-text("${fullText.slice(0, 80)}")`,
      boundingRect: { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left },
      scrollWidth: h3.scrollWidth,
      clientWidth: h3.clientWidth,
      naturalWidth: null,
      naturalHeight: null,
      computedStyle: { flexWrap: computed.flexWrap, overflow: computed.overflow },
      textContent: fullText,
    });
  });

  const container = document.querySelector(containerSelector);
  if (container) {
    const containerRect = container.getBoundingClientRect();
    const containerComputed = getComputedStyle(container);
    results.push({
      selector: containerSelector,
      boundingRect: {
        x: containerRect.x,
        y: containerRect.y,
        width: containerRect.width,
        height: containerRect.height,
        top: containerRect.top,
        right: containerRect.right,
        bottom: containerRect.bottom,
        left: containerRect.left,
      },
      scrollWidth: container.scrollWidth,
      clientWidth: container.clientWidth,
      naturalWidth: null,
      naturalHeight: null,
      computedStyle: { flexWrap: containerComputed.flexWrap, overflow: containerComputed.overflow },
    });

    Array.from(container.children).forEach((child, index) => {
      const r = child.getBoundingClientRect();
      const computed = getComputedStyle(child);
      results.push({
        selector: `${containerSelector} > :nth-child(${index + 1})`,
        boundingRect: { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left },
        scrollWidth: child.scrollWidth,
        clientWidth: child.clientWidth,
        naturalWidth: null,
        naturalHeight: null,
        computedStyle: { flexWrap: computed.flexWrap, overflow: computed.overflow },
      });
    });
  }

  return results;
}
