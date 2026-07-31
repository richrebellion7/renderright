// STUB: will be replaced with real LLM-driven patch generation in a later milestone.
// Returns a hardcoded, plausible-looking diff for each of the 3 known Playground defects.
import type { CodeLocation, IssueGroup, ProposedPatch } from '../../types/index.js';

const PATCH_CONTENT_BY_GROUP: Record<string, Omit<ProposedPatch, 'targetFile'>> = {
  'group-missing-image': {
    diff:
      '--- a/playground/src/data/products.ts\n' +
      '+++ b/playground/src/data/products.ts\n' +
      '@@\n' +
      "-  imageUrl: '/images/desk-lamp-walnut.svg',\n" +
      "+  imageUrl: '/images/desk-lamp.svg',",
    explanation: 'Point the desk-lamp product at an image file that actually exists under public/images/.',
    rootCauseFlag: true,
  },
  'group-text-overflow': {
    diff:
      '--- a/playground/src/components/ProductCard.tsx\n' +
      '+++ b/playground/src/components/ProductCard.tsx\n' +
      '@@\n' +
      '-          <h3 className="whitespace-nowrap text-base font-semibold text-neutral-900">{product.name}</h3>\n' +
      '+          <h3 className="line-clamp-2 text-base font-semibold text-neutral-900">{product.name}</h3>',
    explanation: 'Replace whitespace-nowrap with line-clamp-2 so long titles wrap and clamp instead of overflowing.',
    rootCauseFlag: true,
  },
  'group-flex-overlap': {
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

/** Proposes a code patch for an IssueGroup, optionally revised per reviewer/verification feedback. */
export async function proposePatch(
  group: IssueGroup,
  location: CodeLocation,
  revisionInstruction?: string,
): Promise<ProposedPatch> {
  const content = PATCH_CONTENT_BY_GROUP[group.id] ?? PATCH_CONTENT_BY_GROUP['group-flex-overlap'];
  const explanation = revisionInstruction
    ? `${content.explanation} (revised per feedback: ${revisionInstruction})`
    : content.explanation;

  return {
    ...content,
    explanation,
    // CodeLocation.references[0] is the primary reference (Milestone 5): the 'data'
    // reference for missing-image, the sole 'template' reference otherwise — both
    // happen to match this stub's own hardcoded diff target per group.
    targetFile: location.references[0]?.filePath ?? '',
  };
}
