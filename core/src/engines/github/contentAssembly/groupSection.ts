// Renders ONE VerifiedRepair to ContentNode[]. Every field of group/patch/review/
// verification is represented somewhere below — the completeness invariant this
// project's tests mechanically enforce — as plain, factual "label: value" statements
// grouped into readable paragraphs/lists, never invented or summarized away. No
// per-issue-type branching: the only place a DetectedIssue['type'] is read is
// titleGeneration's fixed label lookup, reused here for the heading.
import type { ContentNode } from '../types.js';
import type { VerifiedRepair } from '../../../types/index.js';
import { singleRepairTitle } from '../titleGeneration.js';

function renderComponentHierarchy(repair: VerifiedRepair): string[] {
  return repair.group.codeLocation.componentHierarchy.map(
    (path) => `Render path: ${path.map((entry) => `${entry.componentName} (${entry.filePath})`).join(' -> ')}`,
  );
}

function renderReferences(repair: VerifiedRepair): string[] {
  return repair.group.codeLocation.references.map((reference) => {
    const classes = reference.matchedClassNames?.length ? reference.matchedClassNames.join(', ') : 'none';
    return (
      `${reference.role} reference in ${reference.filePath} (lines ${reference.lineRange[0]}-${reference.lineRange[1]}): ` +
      `${reference.description} Matched classes: ${classes}. groupingKey=${reference.groupingKey}, editTarget=${reference.editTarget}.`
    );
  });
}

function renderPerObservationResults(repair: VerifiedRepair): string[] {
  return repair.verification.perObservationResults.map(
    (observation) =>
      `${observation.route} @ ${observation.viewport}: detectorType=${observation.detectorType}, ` +
      `issuePresent=${observation.issuePresent}`,
  );
}

function renderRegressionCheckResults(repair: VerifiedRepair): string[] {
  return repair.verification.regressionCheckResults.map(
    (check) =>
      `${check.route} @ ${check.viewport}: detectorType=${check.detectorType}, issuePresent=${check.issuePresent}, ` +
      `isNewRegression=${check.isNewRegression}`,
  );
}

function renderFindings(repair: VerifiedRepair): string[] {
  return repair.review.findings.map((finding) => `${finding.checkName}: passed=${finding.passed} — ${finding.detail}`);
}

export function groupSection(repair: VerifiedRepair): ContentNode[] {
  const { group, patch, review, verification } = repair;
  const nodes: ContentNode[] = [];

  nodes.push({ type: 'heading', level: 2, text: singleRepairTitle(repair) });

  nodes.push({
    type: 'paragraph',
    text:
      `${group.hypothesizedRootCause} (group id: ${group.id}, correlating ${group.issueIds.length} observation(s): ` +
      `${group.issueIds.join(', ')}).`,
  });

  nodes.push({
    type: 'paragraph',
    text:
      `Resolved from detected issue ${group.codeLocation.issueId} in ${group.codeLocation.componentName} via ` +
      `${group.codeLocation.resolutionMethod} (location confidence: ${group.codeLocation.confidence}).`,
  });

  nodes.push({ type: 'list', items: renderComponentHierarchy(repair) });
  nodes.push({ type: 'list', items: renderReferences(repair) });

  nodes.push({
    type: 'paragraph',
    text:
      `Observed on route(s) ${group.observationSummary.affectedRoutes.join(', ')} at viewport(s) ` +
      `${group.observationSummary.affectedViewports.join(', ')} — ${group.observationSummary.observationCount} ` +
      'total observation(s).',
  });

  nodes.push({ type: 'heading', level: 3, text: 'Repair' });
  nodes.push({
    type: 'paragraph',
    text:
      `${patch.explanation} Target file: ${patch.targetFile}. Strategy: ${patch.strategy} (confidence: ` +
      `${patch.confidence}). Addresses the root cause: ${patch.rootCauseFlag}.`,
  });
  nodes.push({ type: 'codeBlock', language: 'diff', content: patch.diff });

  nodes.push({ type: 'heading', level: 3, text: 'Reviewer findings' });
  nodes.push({
    type: 'paragraph',
    text: `Reviewer verdict: approved=${review.approved}.`,
  });
  if (review.concerns.length > 0) {
    nodes.push({ type: 'list', items: review.concerns });
  }
  if (review.revisionInstruction !== undefined) {
    nodes.push({ type: 'paragraph', text: `Revision instruction: ${review.revisionInstruction}` });
  }
  nodes.push({ type: 'list', items: renderFindings(repair) });

  nodes.push({ type: 'heading', level: 3, text: 'Verification evidence' });
  nodes.push({
    type: 'paragraph',
    text:
      `passed=${verification.passed}` +
      (verification.failureCategory !== undefined ? `, failureCategory=${verification.failureCategory}` : '') +
      `. ${verification.explanation}`,
  });
  nodes.push({ type: 'list', items: renderPerObservationResults(repair) });
  nodes.push({ type: 'list', items: renderRegressionCheckResults(repair) });
  if (verification.pixelDiffScore !== undefined) {
    nodes.push({
      type: 'paragraph',
      text:
        `Pixel-diff score (supplementary evidence only, never determines pass/fail): ` +
        `${verification.pixelDiffScore}.`,
    });
  }
  nodes.push({ type: 'image', altText: `Before: ${group.codeLocation.componentName}`, url: verification.beforeScreenshot });
  nodes.push({ type: 'image', altText: `After: ${group.codeLocation.componentName}`, url: verification.afterScreenshot });

  return nodes;
}
