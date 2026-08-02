// The "Implement" flow (v1 productization, Phase 4): turns one already-reviewed
// DesignRecommendation into a real, structurally-checked, build-verified code change —
// the first real producer of Repair's long-dormant 'ai-generated' ProposedPatch
// strategy. Deliberately NOT part of the orchestrator's state machine: this is a single,
// user-triggered action on one recommendation, never a multi-group retry loop.
//
// Reuse, not reinvention: CodeIntelligence's own AST-based source index locates the
// affected component's real file (buildSourceIndex/findComponentRenderPaths — the exact
// same deterministic logic every resolver already uses, just entered by component name
// instead of via a DetectedIssue, since a subjective recommendation has no detector-typed
// issue to resolve from). Repair's fileAccess/diffGeneration helpers compute the diff.
// Reviewer's now-real generic checks (see reviewer.ts) evaluate the resulting patch
// exactly as they would any deterministic one. Verification's environment-provisioning
// submodule confirms the patched instance actually builds and renders — its
// detector-evaluation submodule is deliberately never invoked here, since no detector
// exists for "this spacing looks better"; that judgment stays with the human who clicks
// Implement in the first place.
import type { CodeLocation, IssueGroup, ProposedPatch, ReviewResult, RunCapture, SourceReference } from '../../types/index.js';
import type { DesignRecommendation } from './types.js';
import type { AiProvider } from './providers/types.js';
import { buildSourceIndex, findComponentRenderPaths } from '../codeIntelligence/sourceIndex/buildSourceIndex.js';
import { readRepoFile } from '../repair/fileAccess.js';
import { generateUnifiedDiff } from '../repair/diffGeneration.js';
import { reviewPatch } from '../repair/reviewer.js';
import { provisionEnvironment } from '../verification/environment/provisionEnvironment.js';
import { captureRoutesAndViewports } from '../screenshot/capture.js';
import { generatePatchContent } from './patchGeneration.js';

/** A fixed, honestly-labeled confidence for every ai-generated patch (Milestone 7's
 * ProposedPatch.confidence contract): unlike a deterministic strategy's provably-correct
 * 1.0, an AI-authored change carries no such guarantee. This is not a measurement of
 * this specific patch's quality — Reviewer's structural checks and Verification's
 * build/render check are what actually gate whether it proceeds — it exists only so the
 * field is never left claiming a certainty this path cannot back up. */
const AI_GENERATED_CONFIDENCE = 0.5;

export type ImplementOutcome =
  | { kind: 'no-code-location'; detail: string }
  | { kind: 'patch-generation-failed'; detail: string }
  | { kind: 'no-op'; detail: string }
  | { kind: 'review-rejected'; group: IssueGroup; patch: ProposedPatch; review: ReviewResult }
  | { kind: 'environment-error'; group: IssueGroup; patch: ProposedPatch; review: ReviewResult; detail: string }
  | {
      kind: 'implemented';
      group: IssueGroup;
      patch: ProposedPatch;
      review: ReviewResult;
      beforeScreenshot: string;
      afterScreenshot: string;
      explanation: string;
    };

/** Deterministically locates the recommendation's affected component via CodeIntelligence's
 * real AST-based source index — the same index every resolver already builds from, just
 * looked up by name instead of resolved from a DetectedIssue. */
function locateComponent(componentName: string): CodeLocation | null {
  const index = buildSourceIndex();
  const component = index.components.get(componentName);
  if (!component) return null;

  const reference: SourceReference = {
    role: 'template',
    filePath: component.filePath,
    lineRange: component.jsxElements[0]?.lineRange ?? [1, 1],
    description: `The ${componentName} component, located via Code Intelligence's AST-based source index for the Design Review Implement flow.`,
    groupingKey: true,
    editTarget: true,
  };

  return {
    issueId: `design-recommendation-component:${componentName}`,
    componentName,
    references: [reference],
    componentHierarchy: findComponentRenderPaths(index, componentName),
    confidence: 1.0, // An exact name match against the real source index — deterministic, no ambiguity to hedge.
    resolutionMethod: 'ast',
  };
}

/** Builds the synthetic IssueGroup a DesignRecommendation is evaluated as — self-contained
 * like every real IssueGroup, but with an empty issueIds (honestly: no DetectedIssue
 * underlies a subjective recommendation) and observationSummary derived from which
 * baseline captures Design Review actually reviewed, not fabricated. */
function buildSyntheticGroup(
  recommendation: DesignRecommendation,
  codeLocation: CodeLocation,
  baselineCaptures: readonly RunCapture[],
): IssueGroup {
  const desktopCaptures = baselineCaptures.filter((capture) => capture.viewport === 'desktop');
  return {
    id: `design-recommendation-${recommendation.id}`,
    issueIds: [],
    codeLocation,
    hypothesizedRootCause: recommendation.reasoning,
    observationSummary: {
      affectedRoutes: [...new Set(desktopCaptures.map((capture) => capture.route))],
      affectedViewports: ['desktop'],
      observationCount: desktopCaptures.length,
    },
  };
}

/**
 * Runs the full Implement flow for one recommendation: locate -> generate patch ->
 * review -> provision & capture. Always tears down any provisioned environment before
 * returning, success or failure.
 */
export async function implementRecommendation(
  recommendation: DesignRecommendation,
  baselineCaptures: readonly RunCapture[],
  provider: AiProvider,
): Promise<ImplementOutcome> {
  if (!recommendation.affectedComponent) {
    return {
      kind: 'no-code-location',
      detail: `Recommendation "${recommendation.title}" does not name a specific affectedComponent — nothing to locate or implement.`,
    };
  }

  const codeLocation = locateComponent(recommendation.affectedComponent);
  if (!codeLocation) {
    return {
      kind: 'no-code-location',
      detail: `Could not find a component named "${recommendation.affectedComponent}" in the parsed source index.`,
    };
  }

  const targetFile = codeLocation.references[0].filePath;
  const originalContent = readRepoFile(targetFile);
  const newContent = await generatePatchContent(recommendation, targetFile, originalContent, provider);

  if (newContent === null) {
    return {
      kind: 'patch-generation-failed',
      detail: `The configured AI provider's response for "${recommendation.title}" did not contain a parseable code block.`,
    };
  }

  const diff = generateUnifiedDiff(targetFile, originalContent, newContent);
  if (diff === '') {
    return {
      kind: 'no-op',
      detail: `The AI provider's proposed content for ${targetFile} is identical to the current file.`,
    };
  }

  const patch: ProposedPatch = {
    diff,
    targetFile,
    explanation: recommendation.description,
    rootCauseFlag: true,
    strategy: 'ai-generated',
    confidence: AI_GENERATED_CONFIDENCE,
  };

  const group = buildSyntheticGroup(recommendation, codeLocation, baselineCaptures);
  const review = await reviewPatch(patch, group);

  if (!review.approved) {
    return { kind: 'review-rejected', group, patch, review };
  }

  const provisioning = await provisionEnvironment(patch);
  if (provisioning.kind === 'failed') {
    return {
      kind: 'environment-error',
      group,
      patch,
      review,
      detail: provisioning.classification.detail,
    };
  }

  try {
    const afterCaptures = await captureRoutesAndViewports(provisioning.baseUrl, group.observationSummary.affectedRoutes);
    const afterCapture =
      afterCaptures.find((capture) => capture.viewport === 'desktop') ?? afterCaptures[0];
    const beforeCapture = baselineCaptures.find(
      (capture) => capture.route === afterCapture?.route && capture.viewport === 'desktop',
    );

    return {
      kind: 'implemented',
      group,
      patch,
      review,
      beforeScreenshot: beforeCapture?.screenshotPath ?? '',
      afterScreenshot: afterCapture?.screenshotPath ?? '',
      explanation:
        `A real, patched instance was provisioned and rendered successfully for this AI-generated change to ` +
        `${targetFile}. No automated detector evaluates a subjective design recommendation — review the ` +
        'before/after evidence directly before deciding whether to open a Pull Request.',
    };
  } finally {
    await provisioning.cleanup();
  }
}
