// Deterministic strategy for text-overflow: adds an overflow-handling Tailwind class to
// ProductCard.tsx's <h3> element, via a precise TypeScript-Compiler-API-located
// className string-literal node — never regex/string-splicing (D3).
import ts from 'typescript';
import type { IssueGroup, ProposedPatch, SourceReference } from '../../../types/index.js';
import type { RepairStrategy } from '../types.js';
import { readRepoFile } from '../fileAccess.js';
import { generateUnifiedDiff } from '../diffGeneration.js';

const PRODUCT_CARD_FILE = 'playground/src/components/ProductCard.tsx';
const OVERFLOW_CLASS = 'truncate';

function getEditTarget(group: IssueGroup): SourceReference | undefined {
  return group.codeLocation.references.find((reference) => reference.editTarget);
}

/** Locates the className string-literal node on the <h3> element rendering product.name. */
function findH3ClassNameLiteral(sourceFile: ts.SourceFile): ts.StringLiteral | undefined {
  let found: ts.StringLiteral | undefined;

  function visit(node: ts.Node): void {
    if (found) return;
    if (
      ts.isJsxElement(node) &&
      ts.isIdentifier(node.openingElement.tagName) &&
      node.openingElement.tagName.text === 'h3'
    ) {
      const classNameAttr = node.openingElement.attributes.properties.find(
        (property): property is ts.JsxAttribute => ts.isJsxAttribute(property) && property.name.getText() === 'className',
      );
      if (classNameAttr?.initializer && ts.isStringLiteral(classNameAttr.initializer)) {
        found = classNameAttr.initializer;
        return;
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return found;
}

export const addTextOverflowHandlingStrategy: RepairStrategy = {
  issueType: 'text-overflow',

  matches(group) {
    const editTarget = getEditTarget(group);
    return (
      editTarget?.role === 'template' &&
      editTarget.filePath === PRODUCT_CARD_FILE &&
      editTarget.description.includes('<h3>')
    );
  },

  generate(_group): ProposedPatch {
    const originalContent = readRepoFile(PRODUCT_CARD_FILE);
    const sourceFile = ts.createSourceFile(
      PRODUCT_CARD_FILE,
      originalContent,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );

    const literal = findH3ClassNameLiteral(sourceFile);
    if (!literal) {
      throw new Error(`addTextOverflowHandling: could not locate the <h3> className in ${PRODUCT_CARD_FILE}.`);
    }

    const existingClasses = literal.text.split(/\s+/).filter(Boolean);
    const newClasses = existingClasses.includes(OVERFLOW_CLASS)
      ? existingClasses
      : [...existingClasses, OVERFLOW_CLASS];

    const newContent =
      originalContent.slice(0, literal.getStart(sourceFile)) +
      `"${newClasses.join(' ')}"` +
      originalContent.slice(literal.getEnd());

    const diff = generateUnifiedDiff(PRODUCT_CARD_FILE, originalContent, newContent);

    return {
      diff,
      targetFile: PRODUCT_CARD_FILE,
      explanation: `Added "${OVERFLOW_CLASS}" to the <h3> element's className in ${PRODUCT_CARD_FILE} so long product titles truncate instead of overflowing, preserving every other existing class.`,
      rootCauseFlag: true,
      strategy: 'deterministic',
      confidence: 1.0,
    };
  },
};
