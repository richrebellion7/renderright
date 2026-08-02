import { describe, expect, it } from 'vitest';
import { buildIssueContent } from '../../../src/engines/github/contentAssembly/buildIssueContent.js';
import { assertEveryFieldRepresented, flattenContentText } from './completenessHelper.js';
import { makeFullyPopulatedRunSummary } from './fixtures.js';

describe('buildIssueContent — completeness invariant', () => {
  it('represents every non-empty RunSummary failure category, as the primary content', () => {
    const summary = makeFullyPopulatedRunSummary();

    const content = buildIssueContent(summary);

    assertEveryFieldRepresented(
      {
        failedIssueGroupIds: summary.failedIssueGroupIds,
        unresolvedIssueIds: summary.unresolvedIssueIds,
        noStrategyGroupIds: summary.noStrategyGroupIds,
        environmentErrorGroupIds: summary.environmentErrorGroupIds,
      },
      content.nodes,
    );
  });

  it('titles the issue using the real totalIssuesDetected count', () => {
    const summary = makeFullyPopulatedRunSummary({ totalIssuesDetected: 6 });
    const content = buildIssueContent(summary);
    expect(content.title).toContain('6');
  });
});

describe('buildIssueContent — ordering-independence', () => {
  it('every failure category remains findable regardless of which fields the summary lists them in', () => {
    const summaryA = makeFullyPopulatedRunSummary({
      failedIssueGroupIds: ['group-a'],
      unresolvedIssueIds: ['issue-b'],
      noStrategyGroupIds: ['group-c'],
      environmentErrorGroupIds: ['group-d'],
    });
    const summaryB = makeFullyPopulatedRunSummary({
      failedIssueGroupIds: ['group-d'],
      unresolvedIssueIds: ['group-c'],
      noStrategyGroupIds: ['issue-b'],
      environmentErrorGroupIds: ['group-a'],
    });

    const contentA = buildIssueContent(summaryA);
    const contentB = buildIssueContent(summaryB);

    // Regardless of which category each id was filed under, all four ids are findable
    // in both renderings — a content-scanning test does not depend on that arrangement.
    for (const id of ['group-a', 'issue-b', 'group-c', 'group-d']) {
      expect(flattenContentText(contentA.nodes)).toContain(id);
      expect(flattenContentText(contentB.nodes)).toContain(id);
    }
  });
});

describe('buildIssueContent — no verified repairs required', () => {
  it('produces content using only RunSummary, with no VerifiedRepair input at all', () => {
    const summary = makeFullyPopulatedRunSummary();
    const content = buildIssueContent(summary);
    expect(content.nodes.length).toBeGreaterThan(0);
  });
});
