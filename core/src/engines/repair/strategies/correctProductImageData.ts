// Deterministic strategy for missing-image: corrects products.ts's broken imageUrl AND
// generates a correctly-named local SVG placeholder asset for that product — a single
// multi-file unified diff spanning both changes (D4). Locates the exact broken
// imageUrl string literal via the TypeScript Compiler API (never regex/string-splicing,
// D3), keyed by the editTarget reference's line — the data reference, not the
// template, per D1: the actual mistake lives in products.ts, not ProductCard.tsx.
import ts from 'typescript';
import type { IssueGroup, ProposedPatch, SourceReference } from '../../../types/index.js';
import type { RepairStrategy } from '../types.js';
import { readRepoFile } from '../fileAccess.js';
import { combineDiffs, generateNewFileDiff, generateUnifiedDiff } from '../diffGeneration.js';

const PRODUCTS_DATA_FILE = 'playground/src/data/products.ts';
const IMAGES_DIR = 'playground/public/images';

function getEditTarget(group: IssueGroup): SourceReference | undefined {
  return group.codeLocation.references.find((reference) => reference.editTarget);
}

interface BrokenImageUrlProperty {
  literal: ts.StringLiteral;
  productId: string;
  productName: string;
}

/**
 * Finds the `imageUrl: '...'` property assignment on the line the editTarget reference
 * points at, then walks up to its enclosing product object literal to read the
 * sibling `id`/`name` string properties.
 */
function findBrokenImageUrlProperty(sourceFile: ts.SourceFile, targetLine: number): BrokenImageUrlProperty | undefined {
  let found: BrokenImageUrlProperty | undefined;

  function visit(node: ts.Node): void {
    if (found) return;
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText(sourceFile) === 'imageUrl' &&
      ts.isStringLiteral(node.initializer)
    ) {
      const line = sourceFile.getLineAndCharacterOfPosition(node.initializer.getStart(sourceFile)).line + 1;
      if (line === targetLine) {
        const objectLiteral = node.parent;
        if (ts.isObjectLiteralExpression(objectLiteral)) {
          const idProp = objectLiteral.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) && p.name.getText(sourceFile) === 'id' && ts.isStringLiteral(p.initializer),
          );
          const nameProp = objectLiteral.properties.find(
            (p): p is ts.PropertyAssignment =>
              ts.isPropertyAssignment(p) && p.name.getText(sourceFile) === 'name' && ts.isStringLiteral(p.initializer),
          );
          if (idProp && ts.isStringLiteral(idProp.initializer) && nameProp && ts.isStringLiteral(nameProp.initializer)) {
            found = {
              literal: node.initializer,
              productId: idProp.initializer.text,
              productName: nameProp.initializer.text,
            };
            return;
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

function escapeXmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * A generic flat-colored placeholder, 400x300, matching the pattern shared by every
 * existing product SVG (viewBox="0 0 400 300", a flat rect background, one simple
 * accent shape, product name centered as text at the same coordinates/font). Doesn't
 * attempt to depict the specific product — that requires design judgment, out of scope
 * for a deterministic strategy — only the shared structural pattern.
 */
function generatePlaceholderSvg(productName: string): string {
  const label = escapeXmlText(productName);
  return (
    '<svg width="400" height="300" viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg">\n' +
    '  <rect width="400" height="300" fill="#e2e8f0"/>\n' +
    '  <rect x="150" y="110" width="100" height="80" rx="8" fill="#94a3b8"/>\n' +
    `  <text x="200" y="255" font-family="system-ui, sans-serif" font-size="20" fill="#334155" text-anchor="middle">${label}</text>\n` +
    '</svg>\n'
  );
}

export const correctProductImageDataStrategy: RepairStrategy = {
  issueType: 'missing-image',

  matches(group) {
    const editTarget = getEditTarget(group);
    return editTarget?.role === 'data' && editTarget.filePath === PRODUCTS_DATA_FILE;
  },

  generate(group): ProposedPatch {
    const editTarget = getEditTarget(group);
    if (!editTarget) {
      throw new Error('correctProductImageData: group has no editTarget reference.');
    }

    const originalContent = readRepoFile(PRODUCTS_DATA_FILE);
    const sourceFile = ts.createSourceFile(
      PRODUCTS_DATA_FILE,
      originalContent,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );

    const broken = findBrokenImageUrlProperty(sourceFile, editTarget.lineRange[0]);
    if (!broken) {
      throw new Error(
        `correctProductImageData: could not locate the broken imageUrl property at ${PRODUCTS_DATA_FILE}:${editTarget.lineRange[0]}.`,
      );
    }

    const assetFilePath = `${IMAGES_DIR}/${broken.productId}.svg`;
    const newImageUrl = `/images/${broken.productId}.svg`;

    const newProductsContent =
      originalContent.slice(0, broken.literal.getStart(sourceFile)) +
      `'${newImageUrl}'` +
      originalContent.slice(broken.literal.getEnd());

    const productsDiff = generateUnifiedDiff(PRODUCTS_DATA_FILE, originalContent, newProductsContent);
    const assetDiff = generateNewFileDiff(assetFilePath, generatePlaceholderSvg(broken.productName));

    return {
      diff: combineDiffs(productsDiff, assetDiff),
      targetFile: PRODUCTS_DATA_FILE,
      explanation:
        `Pointed the ${broken.productId} product's imageUrl at a newly-generated local placeholder asset ` +
        `(${assetFilePath}) that actually exists under public/images/, and created that asset.`,
      rootCauseFlag: true,
      strategy: 'deterministic',
      confidence: 1.0,
    };
  },
};
