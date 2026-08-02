// "Explain this Fix" (Additional Product Requirement #8) — the complete deterministic
// reasoning chain (Detector -> Evidence -> Code Location -> Planning Decision -> Repair
// Strategy -> Reviewer Findings -> Verification Result), generated entirely from
// already-produced pipeline artifacts on a single VerifiedRepair. No AI anywhere here:
// every line is a direct read of a field this project's deterministic engines already
// produced, in the same "plain, factual, traceable" style GitHub Engine's groupSection
// rendering (Milestone 10) established.
import type { VerifiedRepair } from './types';

export interface FixExplanationStep {
  stage: 'Detector' | 'Evidence' | 'Code Location' | 'Planning Decision' | 'Repair Strategy' | 'Reviewer Findings' | 'Verification Result';
  summary: string;
  details: string[];
}

export function buildFixExplanation(repair: VerifiedRepair): FixExplanationStep[] {
  const { group, patch, review, verification } = repair;
  const primaryDetectorType = verification.perObservationResults[0]?.detectorType ?? 'unknown';

  return [
    {
      stage: 'Detector',
      summary: `The "${primaryDetectorType}" detector flagged this defect.`,
      details: [
        `Detector type: ${primaryDetectorType}`,
        `Correlates ${group.issueIds.length} observation(s): ${group.issueIds.join(', ')}`,
      ],
    },
    {
      stage: 'Evidence',
      summary: `Observed on ${group.observationSummary.affectedRoutes.length} route(s), ${group.observationSummary.affectedViewports.length} viewport(s).`,
      details: [
        `Routes: ${group.observationSummary.affectedRoutes.join(', ')}`,
        `Viewports: ${group.observationSummary.affectedViewports.join(', ')}`,
        `Total observation count: ${group.observationSummary.observationCount}`,
      ],
    },
    {
      stage: 'Code Location',
      summary: `Resolved to ${group.codeLocation.componentName} via ${group.codeLocation.resolutionMethod} (confidence ${group.codeLocation.confidence}).`,
      details: group.codeLocation.references.map(
        (ref) =>
          `${ref.role} reference in ${ref.filePath} (lines ${ref.lineRange[0]}-${ref.lineRange[1]}): ${ref.description}`,
      ),
    },
    {
      stage: 'Planning Decision',
      summary: group.hypothesizedRootCause,
      details: [`Grouped as ${group.id}`],
    },
    {
      stage: 'Repair Strategy',
      summary: `${patch.explanation}`,
      details: [
        `Strategy: ${patch.strategy}`,
        `Confidence: ${patch.confidence}`,
        `Target file: ${patch.targetFile}`,
        `Addresses root cause: ${patch.rootCauseFlag}`,
      ],
    },
    {
      stage: 'Reviewer Findings',
      summary: `Reviewer verdict: ${review.approved ? 'approved' : 'rejected'}.`,
      details: review.findings.map((finding) => `${finding.checkName}: passed=${finding.passed} — ${finding.detail}`),
    },
    {
      stage: 'Verification Result',
      summary: verification.explanation,
      details: [
        ...verification.perObservationResults.map(
          (o) => `${o.route} @ ${o.viewport}: ${o.detectorType} issuePresent=${o.issuePresent}`,
        ),
        ...verification.regressionCheckResults.map(
          (r) => `${r.route} @ ${r.viewport}: ${r.detectorType} issuePresent=${r.issuePresent} isNewRegression=${r.isNewRegression}`,
        ),
      ],
    },
  ];
}
