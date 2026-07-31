// Engine-internal shapes for the parsed Playground source. Not part of the shared type
// contracts (core/src/types/index.ts) — nothing outside codeIntelligence/ needs these.

/** One JSX element found within a component's source, with enough detail to resolve issues against. */
export interface JsxElementRecord {
  /** Lowercase for host elements ('div', 'img', 'h3'), PascalCase for component references. */
  tagName: string;
  /** The static string from a plain `className="..."` attribute; null if absent or dynamic. */
  className: string | null;
  /** className.split(/\s+/), or [] if className is null. */
  matchedClassNames: string[];
  /** 1-indexed, inclusive [startLine, endLine] spanning the whole JSX element. */
  lineRange: [number, number];
}

/** One component discovered via `export default function X(...)` in a parsed .tsx file. */
export interface ComponentDefinition {
  componentName: string;
  /** Repo-root-relative path with forward slashes, e.g. "playground/src/components/Navbar.tsx". */
  filePath: string;
  /** Every JSX element found anywhere in the component's body, in document order. */
  jsxElements: JsxElementRecord[];
  /** Names of other known (registered) components directly referenced anywhere in this
   * component's JSX — including inside prop values, e.g. `element={<Home />}` — since
   * that's still a genuine render relationship, just expressed via a prop. */
  usesComponents: string[];
}

/**
 * The full parsed-source index for one run: every component definition, keyed by name,
 * plus which components are page-level entry points (their defining file lives under
 * playground/src/pages/) — used as the starting points for component-hierarchy paths.
 */
export interface SourceIndex {
  components: Map<string, ComponentDefinition>;
  pageComponentNames: string[];
}
