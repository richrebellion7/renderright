// Renders RunSummary's 4 already-categorized failure ID lists to ContentNode[] — GitHub
// never re-derives or re-classifies a failure, only renders the categories the
// orchestrator already computed. One labeled sub-list per category, included only when
// that category is non-empty; returns [] entirely when every category is empty.
import type { ContentNode } from '../types.js';
import type { RunSummary } from '../../../types/index.js';

interface FailureCategory {
  label: string;
  ids: readonly string[];
}

function categories(summary: Omit<RunSummary, 'githubOutcome'>): FailureCategory[] {
  return [
    { label: 'Groups that exhausted repair/review/verification retries', ids: summary.failedIssueGroupIds },
    { label: 'Issues that could not be located in source', ids: summary.unresolvedIssueIds },
    {
      label: 'Groups for which no repair strategy could confidently produce a fix',
      ids: summary.noStrategyGroupIds,
    },
    {
      label: "Groups whose verification failed for infrastructure reasons unrelated to the patch's content",
      ids: summary.environmentErrorGroupIds,
    },
  ];
}

export function failureSummarySection(summary: Omit<RunSummary, 'githubOutcome'>): ContentNode[] {
  const nonEmpty = categories(summary).filter((category) => category.ids.length > 0);
  if (nonEmpty.length === 0) {
    return [];
  }

  const nodes: ContentNode[] = [{ type: 'heading', level: 2, text: 'Outstanding issues' }];
  for (const category of nonEmpty) {
    nodes.push({ type: 'paragraph', text: category.label });
    nodes.push({ type: 'list', items: [...category.ids] });
  }
  return nodes;
}
