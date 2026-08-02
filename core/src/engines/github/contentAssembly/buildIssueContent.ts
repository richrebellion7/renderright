// Assembles the Issue case's ReportContent: zero VerifiedRepairs, so the failure
// summary is the primary content this time (RunSummary's failure lists are the only
// evidence available), followed by the standing limitations section.
import type { ReportContent } from '../types.js';
import type { RunSummary } from '../../../types/index.js';
import { generateIssueTitle } from '../titleGeneration.js';
import { failureSummarySection } from './failureSummarySection.js';
import { limitationsSection } from './limitationsSection.js';

export function buildIssueContent(summary: Omit<RunSummary, 'githubOutcome'>): ReportContent {
  return {
    title: generateIssueTitle(summary.totalIssuesDetected),
    nodes: [...failureSummarySection(summary), ...limitationsSection()],
  };
}
