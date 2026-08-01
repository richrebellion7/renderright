// D3.3 (lightweight): patch.targetFile must match the filePath of the group's primary
// editTarget reference — not a re-derivation of correctness, just confirming the
// patch's own stated metadata isn't self-contradictory.
import type { IssueGroup, ProposedPatch, ReviewFinding, SourceReference } from '../../../types/index.js';
import type { ReviewCheck } from './types.js';

function getPrimaryEditTarget(group: IssueGroup): SourceReference | undefined {
  return group.codeLocation.references.find((reference) => reference.editTarget);
}

export const metadataPlausibilityCheck: ReviewCheck = {
  checkName: 'metadataPlausibility',

  run(group: IssueGroup, patch: ProposedPatch): ReviewFinding {
    const editTarget = getPrimaryEditTarget(group);

    if (!editTarget) {
      return {
        checkName: 'metadataPlausibility',
        passed: false,
        detail: `Group "${group.id}" has no reference marked editTarget — cannot verify patch.targetFile plausibility.`,
      };
    }

    if (patch.targetFile !== editTarget.filePath) {
      return {
        checkName: 'metadataPlausibility',
        passed: false,
        detail:
          `patch.targetFile ("${patch.targetFile}") does not match group "${group.id}"'s primary editTarget ` +
          `reference file ("${editTarget.filePath}").`,
      };
    }

    return {
      checkName: 'metadataPlausibility',
      passed: true,
      detail: `patch.targetFile ("${patch.targetFile}") matches group "${group.id}"'s primary editTarget reference file.`,
    };
  },
};
