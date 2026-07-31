import ts from 'typescript';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ComponentDefinition, JsxElementRecord, SourceIndex } from './types.js';
import type { ComponentHierarchyEntry } from '../../../types/index.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const PLAYGROUND_SRC_DIR = join(REPO_ROOT, 'playground', 'src');

function toRepoRelativePath(absolutePath: string): string {
  return relative(REPO_ROOT, absolutePath).split(sep).join('/');
}

/** Recursively collects every .tsx file under `dir`. */
function findTsxFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...findTsxFiles(fullPath));
    } else if (entry.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files;
}

function getLineRange(node: ts.Node, sourceFile: ts.SourceFile): [number, number] {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
  const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
  return [start, end];
}

function extractClassName(attributes: ts.JsxAttributes): string | null {
  for (const prop of attributes.properties) {
    if (!ts.isJsxAttribute(prop) || prop.name.getText() !== 'className') continue;
    const initializer = prop.initializer;
    if (initializer && ts.isStringLiteral(initializer)) {
      return initializer.text;
    }
    // Dynamic className (JsxExpression, template literal, etc.) — not a static string,
    // so genuinely unavailable, not just unhandled. This milestone's 3 known resolvers
    // only ever look up elements that do have a static className in the real Playground.
    return null;
  }
  return null;
}

function toJsxElementRecord(
  tagName: string,
  attributes: ts.JsxAttributes,
  node: ts.Node,
  sourceFile: ts.SourceFile,
): JsxElementRecord {
  const className = extractClassName(attributes);
  return {
    tagName,
    className,
    matchedClassNames: className ? className.split(/\s+/).filter(Boolean) : [],
    lineRange: getLineRange(node, sourceFile),
  };
}

/** Recursively walks every descendant of `node` (including inside prop/attribute values,
 * e.g. `element={<Home />}`, which is a genuine render relationship) collecting JSX elements. */
function collectJsxElements(node: ts.Node, sourceFile: ts.SourceFile, out: JsxElementRecord[]): void {
  if (ts.isJsxElement(node)) {
    out.push(toJsxElementRecord(node.openingElement.tagName.getText(sourceFile), node.openingElement.attributes, node, sourceFile));
  } else if (ts.isJsxSelfClosingElement(node)) {
    out.push(toJsxElementRecord(node.tagName.getText(sourceFile), node.attributes, node, sourceFile));
  }
  ts.forEachChild(node, (child) => collectJsxElements(child, sourceFile, out));
}

/** True for `export default function ComponentName(...) { ... }` — the only pattern
 * every real Playground component actually uses (verified against all 8 of them). */
function getDefaultExportedFunctionName(statement: ts.Statement): string | null {
  if (!ts.isFunctionDeclaration(statement) || !statement.name) return null;
  const modifiers = ts.getModifiers(statement) ?? [];
  const hasExport = modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const hasDefault = modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
  return hasExport && hasDefault ? statement.name.text : null;
}

/**
 * Parses every playground/src/**\/*.tsx file once, via the TypeScript compiler API's
 * syntactic parser (ts.createSourceFile — no type-checker/program needed, since this
 * milestone only needs JSX structure, not type information), producing a component
 * registry, each component's JSX elements, and — once every component is known — which
 * other known components each one renders (including via prop values), for hierarchy
 * derivation.
 */
export function buildSourceIndex(): SourceIndex {
  const components = new Map<string, ComponentDefinition>();

  for (const filePath of findTsxFiles(PLAYGROUND_SRC_DIR)) {
    const sourceText = readFileSync(filePath, 'utf8');
    const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

    for (const statement of sourceFile.statements) {
      const componentName = getDefaultExportedFunctionName(statement);
      if (!componentName) continue;

      const jsxElements: JsxElementRecord[] = [];
      collectJsxElements(statement, sourceFile, jsxElements);

      components.set(componentName, {
        componentName,
        filePath: toRepoRelativePath(filePath),
        jsxElements,
        usesComponents: [], // filled in below, once every component name is known
      });
    }
  }

  for (const component of components.values()) {
    const used = new Set<string>();
    for (const element of component.jsxElements) {
      if (components.has(element.tagName)) {
        used.add(element.tagName);
      }
    }
    component.usesComponents = [...used];
  }

  const pageComponentNames = [...components.values()]
    .filter((component) => component.filePath.includes('/pages/'))
    .map((component) => component.componentName);

  return { components, pageComponentNames };
}

/**
 * Finds every render path from a page-level entry point (playground/src/pages/*) down
 * to `targetComponentName`, via the real component-usage graph — not hardcoded. A
 * component reached through more than one parent (e.g. FeatureBadges, rendered by
 * Navbar, which both Home and Products render) yields one path per page. Pages, rather
 * than every graph root, are used as starting points because App.tsx's routing table
 * (`element={<Home />}`) is itself a genuine usage edge — a true graph-root search would
 * prepend "App" to every path, which is accurate but not a meaningful "component
 * hierarchy" for a human or Repair to reason about; pages are the real entry points a
 * defect's blast radius should be described from.
 */
export function findComponentRenderPaths(index: SourceIndex, targetComponentName: string): ComponentHierarchyEntry[][] {
  const paths: ComponentHierarchyEntry[][] = [];

  function search(currentName: string, pathSoFar: ComponentHierarchyEntry[], visited: Set<string>): void {
    const component = index.components.get(currentName);
    if (!component || visited.has(currentName)) return;

    const entry: ComponentHierarchyEntry = { componentName: component.componentName, filePath: component.filePath };
    const nextPath = [...pathSoFar, entry];

    if (currentName === targetComponentName) {
      paths.push(nextPath);
      return;
    }

    const nextVisited = new Set(visited).add(currentName);
    for (const usedName of component.usesComponents) {
      search(usedName, nextPath, nextVisited);
    }
  }

  for (const pageName of index.pageComponentNames) {
    search(pageName, [], new Set());
  }

  return paths;
}
