// Assembles the PR case's ReportContent: one groupSection per VerifiedRepair (in the
// given order), the failure summary (only if any category is non-empty — the section
// itself already returns [] in that case), and the standing limitations section.
import type { ReportContent } from '../types.js';
import type { RunSummary, VerifiedRepair } from '../../../types/index.js';
import { generatePrTitle } from '../titleGeneration.js';
import { groupSection } from './groupSection.js';
import { failureSummarySection } from './failureSummarySection.js';
import { limitationsSection } from './limitationsSection.js';

export function buildPrContent(
  repairs: readonly VerifiedRepair[],
  summary: Omit<RunSummary, 'githubOutcome'>,
): ReportContent {
  return {
    title: generatePrTitle(repairs),
    nodes: [
      ...repairs.flatMap((repair) => groupSection(repair)),
      ...failureSummarySection(summary),
      ...limitationsSection(),
    ],
  };
}
