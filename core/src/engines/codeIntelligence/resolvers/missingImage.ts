import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CodeLocation, DetectedIssue, ElementGeometry, SourceReference } from '../../../types/index.js';
import type { Resolver } from '../types.js';
import type { SourceIndex } from '../sourceIndex/types.js';
import { findComponentRenderPaths } from '../sourceIndex/buildSourceIndex.js';
import { getFallbackLocation } from '../fallback/fallbackLookup.js';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const PRODUCTS_DATA_FILE_REPO_RELATIVE = 'playground/src/data/products.ts';

/**
 * products.ts is a .ts file, not .tsx — outside the JSX-oriented SourceIndex (which
 * only parses playground/src/**\/*.tsx). This resolver does its own small, dedicated
 * AST parse of it — still the TypeScript compiler API, still deterministic, no
 * ripgrep/text search — to find the exact line of the literal `src` string value.
 */
function findDataReference(srcValue: string): SourceReference | null {
  const absolutePath = join(REPO_ROOT, ...PRODUCTS_DATA_FILE_REPO_RELATIVE.split('/'));
  const sourceText = readFileSync(absolutePath, 'utf8');
  const sourceFile = ts.createSourceFile(absolutePath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

  let found: ts.StringLiteral | null = null;
  function walk(node: ts.Node): void {
    if (found) return;
    if (ts.isStringLiteral(node) && node.text === srcValue) {
      found = node;
      return;
    }
    ts.forEachChild(node, walk);
  }
  walk(sourceFile);

  if (!found) return null;

  const line = sourceFile.getLineAndCharacterOfPosition((found as ts.StringLiteral).getStart(sourceFile)).line + 1;
  return {
    role: 'data',
    filePath: PRODUCTS_DATA_FILE_REPO_RELATIVE,
    lineRange: [line, line],
    description: `The literal imageUrl value "${srcValue}" in the products data array.`,
    // Milestone 7 correction: the data reference is NOT the grouping identity (the
    // template is — it's the stable, structurally-reusable location across multiple
    // broken-image instances), but it IS the correct edit target — the actual mistake
    // lives here, not in the template.
    groupingKey: false,
    editTarget: true,
  };
}

function findTemplateReference(index: SourceIndex): SourceReference | null {
  const productCard = index.components.get('ProductCard');
  const imgElement = productCard?.jsxElements.find((el) => el.tagName === 'img');
  if (!productCard || !imgElement) return null;

  return {
    role: 'template',
    filePath: productCard.filePath,
    lineRange: imgElement.lineRange,
    description: 'The <img> element in ProductCard.tsx that renders product.imageUrl.',
    matchedClassNames: imgElement.matchedClassNames,
    groupingKey: true,
    editTarget: false,
  };
}

export const missingImageResolver: Resolver = {
  type: 'missing-image',

  resolve(issue: DetectedIssue, capture: ElementGeometry, index: SourceIndex): CodeLocation {
    const srcValue = capture.src;
    const dataReference = srcValue ? findDataReference(srcValue) : null;
    const templateReference = findTemplateReference(index);

    if (!dataReference || !templateReference) {
      return getFallbackLocation(issue);
    }

    return {
      issueId: issue.id,
      componentName: 'ProductCard',
      references: [dataReference, templateReference],
      componentHierarchy: findComponentRenderPaths(index, 'ProductCard'),
      confidence: 1.0, // Both references are exact AST matches — a literal string match
      // in the data file and a unique <img> element in the template — with no ambiguity
      // to hedge against, unlike overflow detection which is a matter of degree.
      resolutionMethod: 'ast',
    };
  },
};
