// Deterministic strategy for horizontal-overflow: adds `flex-wrap` to FeatureBadges.tsx's
// container <div>, via a precise TypeScript-Compiler-API-located className string-literal
// node — never regex/string-splicing (D3).
import ts from 'typescript';
import type { IssueGroup, ProposedPatch, SourceReference } from '../../../types/index.js';
import type { RepairStrategy } from '../types.js';
import { readRepoFile } from '../fileAccess.js';
import { generateUnifiedDiff } from '../diffGeneration.js';

const FEATURE_BADGES_FILE = 'playground/src/components/FeatureBadges.tsx';
const FLEX_WRAP_CLASS = 'flex-wrap';

function getEditTarget(group: IssueGroup): SourceReference | undefined {
  return group.codeLocation.references.find((reference) => reference.editTarget);
}

/** Locates the className string-literal node on the container <div> (FeatureBadges.tsx has exactly one). */
function findContainerDivClassNameLiteral(sourceFile: ts.SourceFile): ts.StringLiteral | undefined {
  let found: ts.StringLiteral | undefined;

  function visit(node: ts.Node): void {
    if (found) return;
    if (
      ts.isJsxElement(node) &&
      ts.isIdentifier(node.openingElement.tagName) &&
      node.openingElement.tagName.text === 'div'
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

export const addFlexWrapStrategy: RepairStrategy = {
  issueType: 'horizontal-overflow',

  matches(group) {
    const editTarget = getEditTarget(group);
    return (
      editTarget?.role === 'template' &&
      editTarget.filePath === FEATURE_BADGES_FILE &&
      (editTarget.matchedClassNames?.includes('flex') ?? false)
    );
  },

  generate(_group): ProposedPatch {
    const originalContent = readRepoFile(FEATURE_BADGES_FILE);
    const sourceFile = ts.createSourceFile(
      FEATURE_BADGES_FILE,
      originalContent,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );

    const literal = findContainerDivClassNameLiteral(sourceFile);
    if (!literal) {
      throw new Error(`addFlexWrap: could not locate the container <div> className in ${FEATURE_BADGES_FILE}.`);
    }

    const existingClasses = literal.text.split(/\s+/).filter(Boolean);
    const newClasses = existingClasses.includes(FLEX_WRAP_CLASS)
      ? existingClasses
      : [...existingClasses, FLEX_WRAP_CLASS];

    const newContent =
      originalContent.slice(0, literal.getStart(sourceFile)) +
      `"${newClasses.join(' ')}"` +
      originalContent.slice(literal.getEnd());

    const diff = generateUnifiedDiff(FEATURE_BADGES_FILE, originalContent, newContent);

    return {
      diff,
      targetFile: FEATURE_BADGES_FILE,
      explanation: `Added "${FLEX_WRAP_CLASS}" to the container <div>'s className in ${FEATURE_BADGES_FILE} so badges wrap to a second line instead of overflowing horizontally, preserving every other existing class.`,
      rootCauseFlag: true,
      strategy: 'deterministic',
      confidence: 1.0,
    };
  },
};
