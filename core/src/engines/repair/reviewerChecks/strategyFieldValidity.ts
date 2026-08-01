// D3.2: if strategy === 'deterministic', confidence must be exactly 1.0 — the same
// binary-correctness reasoning already applied to Detection's and Code Intelligence's
// deterministic outputs. Any other value indicates an internal inconsistency in
// Repair's own output, worth catching here rather than silently trusting it.
import type { IssueGroup, ProposedPatch, ReviewFinding } from '../../../types/index.js';
import type { ReviewCheck } from './types.js';

export const strategyFieldValidityCheck: ReviewCheck = {
  checkName: 'strategyFieldValidity',

  run(_group: IssueGroup, patch: ProposedPatch): ReviewFinding {
    if (patch.strategy === 'deterministic' && patch.confidence !== 1.0) {
      return {
        checkName: 'strategyFieldValidity',
        passed: false,
        detail: `A deterministic patch must have confidence exactly 1.0, but found ${patch.confidence}.`,
      };
    }

    return {
      checkName: 'strategyFieldValidity',
      passed: true,
      detail: `patch.strategy ("${patch.strategy}") and patch.confidence (${patch.confidence}) are internally consistent.`,
    };
  },
};
