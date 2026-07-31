// Real Code Intelligence engine (Milestone 5): 100% deterministic AST-based source
// resolution via the TypeScript compiler API — no ripgrep, no external shell-out
// text-search, no LLM/network I/O. Keeps the "locateCode" export name the orchestrator
// has called since Milestone 2, with a widened signature (adds `captures` — see Step
// 0.2's real determination: the orchestrator now retains RunCapture[] after
// CAPTURING_BASELINE and passes it through, with zero state/transition changes).
import type { CodeLocation, DetectedIssue, IssueGroup, RunCapture } from '../../types/index.js';
import type { SourceIndex } from './sourceIndex/types.js';
import { buildSourceIndex } from './sourceIndex/buildSourceIndex.js';
import { resolverRegistry } from './resolverRegistry.js';
import { getFallbackLocation } from './fallback/fallbackLookup.js';

// Built once per process — locateCode is called once per IssueGroup (a handful of
// times per run), and playground/src can't change mid-run, so re-parsing it on every
// call would be redundant. Reused across multiple runPipeline() calls within the same
// process (e.g. in tests) too, which is still correct: the same immutable source
// re-parses to the same index.
let cachedIndex: SourceIndex | null = null;
function getSourceIndex(): SourceIndex {
  if (!cachedIndex) {
    cachedIndex = buildSourceIndex();
  }
  return cachedIndex;
}

/**
 * Locates the source responsible for an IssueGroup's root cause. Finds the group's
 * representative DetectedIssue and its matching captured ElementGeometry, then hands
 * both to whichever registered Resolver matches the issue's type — no per-type
 * conditional branching here; each Resolver owns its own AST lookup logic.
 */
export async function locateCode(
  group: IssueGroup,
  allIssues: DetectedIssue[],
  captures: RunCapture[],
): Promise<CodeLocation> {
  const issue = allIssues.find((candidate) => group.issueIds.includes(candidate.id));
  if (!issue) {
    // Should not happen: every IssueGroup is built from real issueIds. There's no real
    // issue to resolve against here — not even enough to consult the fallback table,
    // which needs a real issue for its id/type — so this degrades fully rather than
    // guessing.
    return {
      issueId: group.id,
      componentName: 'unknown',
      references: [],
      componentHierarchy: [],
      confidence: 0,
      resolutionMethod: 'fallback-lookup',
    };
  }

  const capture = captures.find((c) => c.route === issue.route && c.viewport === issue.viewport);
  const element = capture?.elements.find((candidate) => candidate.selector === issue.elementSelector);
  if (!element) {
    return getFallbackLocation(issue);
  }

  const resolver = resolverRegistry.find((candidate) => candidate.type === issue.type);
  if (!resolver) {
    return getFallbackLocation(issue);
  }

  return resolver.resolve(issue, element, getSourceIndex());
}
