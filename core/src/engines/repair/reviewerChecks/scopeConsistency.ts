// D3.1: every file the diff MODIFIES (not creates) must be among the group's
// editTarget-flagged reference file paths. A file the diff CREATES is always
// permitted — it couldn't have been a pre-existing editTarget reference, since it
// didn't exist before Repair ran (e.g. the missing-image strategy's new SVG asset).
import type { IssueGroup, ProposedPatch, ReviewFinding } from '../../../types/index.js';
import type { ReviewCheck } from './types.js';
import { parseDiffHeaders } from './diffHeaderParsing.js';

export const scopeConsistencyCheck: ReviewCheck = {
  checkName: 'scopeConsistency',

  run(group: IssueGroup, patch: ProposedPatch): ReviewFinding {
    const editTargetFilePaths = new Set(
      group.codeLocation.references.filter((reference) => reference.editTarget).map((reference) => reference.filePath),
    );
    const { modifiedFiles } = parseDiffHeaders(patch.diff);

    const offendingFile = modifiedFiles.find((file) => !editTargetFilePaths.has(file));
    if (offendingFile) {
      return {
        checkName: 'scopeConsistency',
        passed: false,
        detail:
          `Diff modifies "${offendingFile}", which is not among group "${group.id}"'s declared ` +
          `editTarget file(s) (${[...editTargetFilePaths].join(', ') || 'none'}).`,
      };
    }

    return {
      checkName: 'scopeConsistency',
      passed: true,
      detail: `Every modified file is among group "${group.id}"'s declared editTarget file(s); created files are unconditionally permitted.`,
    };
  },
};
