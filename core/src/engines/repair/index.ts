// STUB: will be replaced with real LLM-driven patch generation in a later milestone.
// Returns a hardcoded, plausible-looking diff for each of the 3 known Playground defects.
import type { CodeLocation, IssueGroup, ProposedPatch, SourceReference } from '../../types/index.js';

/**
 * Keyed by the primary reference's filePath+lineRange, not by IssueGroup.id (Milestone
 * 6, Decision 8 / Acceptance Criterion 16: group ids are opaque and content-derived —
 * no downstream engine may branch on their literal value). This key is derived the
 * same way Planning derives its own grouping key, but computed independently here from
 * the group's own embedded codeLocation, not by reaching into how Planning built it.
 */
const PATCH_CONTENT_BY_PRIMARY_LOCATION: Record<string, Omit<ProposedPatch, 'targetFile' | 'strategy' | 'confidence'>> = {
  'playground/src/components/ProductCard.tsx:11-15': {
    diff:
      '--- a/playground/src/data/products.ts\n' +
      '+++ b/playground/src/data/products.ts\n' +
      '@@\n' +
      "-  imageUrl: '/images/desk-lamp-walnut.svg',\n" +
      "+  imageUrl: '/images/desk-lamp.svg',",
    explanation: 'Point the desk-lamp product at an image file that actually exists under public/images/.',
    rootCauseFlag: true,
  },
  'playground/src/components/ProductCard.tsx:18-18': {
    diff:
      '--- a/playground/src/components/ProductCard.tsx\n' +
      '+++ b/playground/src/components/ProductCard.tsx\n' +
      '@@\n' +
      '-          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900">{product.name}</h3>\n' +
      '+          <h3 className="line-clamp-2 text-base font-semibold text-neutral-900">{product.name}</h3>',
    explanation: 'Replace whitespace-nowrap with line-clamp-2 so long titles wrap and clamp instead of overflowing.',
    rootCauseFlag: true,
  },
  'playground/src/components/FeatureBadges.tsx:6-15': {
    diff:
      '--- a/playground/src/components/FeatureBadges.tsx\n' +
      '+++ b/playground/src/components/FeatureBadges.tsx\n' +
      '@@\n' +
      '-    <div className="flex gap-2 px-4 py-2">\n' +
      '+    <div className="flex flex-wrap gap-2 px-4 py-2">',
    explanation: 'Add flex-wrap to the badges container so badges wrap to a second line instead of overlapping.',
    rootCauseFlag: true,
  },
};
const FALLBACK_KEY = 'playground/src/components/FeatureBadges.tsx:6-15';

function getEditTargetReference(location: CodeLocation): SourceReference | undefined {
  return location.references.find((reference) => reference.editTarget);
}

function editTargetLocationKey(reference: SourceReference): string {
  return `${reference.filePath}:${reference.lineRange[0]}-${reference.lineRange[1]}`;
}

/** Proposes a code patch for an IssueGroup, optionally revised per reviewer/verification feedback. */
export async function proposePatch(
  _group: IssueGroup,
  location: CodeLocation,
  revisionInstruction?: string,
): Promise<ProposedPatch> {
  const editTargetReference = getEditTargetReference(location);
  const key = editTargetReference ? editTargetLocationKey(editTargetReference) : FALLBACK_KEY;
  const content = PATCH_CONTENT_BY_PRIMARY_LOCATION[key] ?? PATCH_CONTENT_BY_PRIMARY_LOCATION[FALLBACK_KEY];
  const explanation = revisionInstruction
    ? `${content.explanation} (revised per feedback: ${revisionInstruction})`
    : content.explanation;

  return {
    ...content,
    explanation,
    targetFile: editTargetReference?.filePath ?? '',
    strategy: 'deterministic',
    confidence: 1.0,
  };
}
