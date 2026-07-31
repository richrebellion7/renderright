// Real Code Intelligence engine (Milestone 5, batch entrypoint Milestone 6): 100%
// deterministic AST-based source resolution via the TypeScript compiler API — no
// ripgrep, no external shell-out text-search, no LLM/network I/O.
//
// Milestone 6: Planning's grouping algorithm needs every issue's location before it can
// group anything, so LOCATING moved from a per-group, post-Planning step to a batch,
// pre-Planning one (see stateMachine.ts). This entrypoint reflects that: it resolves
// every real DetectedIssue in one pass instead of being invoked once per IssueGroup.
import type { DetectedIssue, LocationResolutionResult, RunCapture } from '../../types/index.js';
import type { SourceIndex } from './sourceIndex/types.js';
import { buildSourceIndex } from './sourceIndex/buildSourceIndex.js';
import { resolverRegistry } from './resolverRegistry.js';
import { getFallbackLocation } from './fallback/fallbackLookup.js';

// Built once per process — playground/src can't change mid-run, so re-parsing it more
// than once per run would be redundant. Reused across multiple runPipeline() calls
// within the same process (e.g. in tests) too, which is still correct: the same
// immutable source re-parses to the same index.
let cachedIndex: SourceIndex | null = null;
function getSourceIndex(): SourceIndex {
  if (!cachedIndex) {
    cachedIndex = buildSourceIndex();
  }
  return cachedIndex;
}

/**
 * Resolves a single DetectedIssue against its matching captured ElementGeometry, via
 * whichever registered Resolver matches the issue's type — no per-type conditional
 * branching here; each Resolver owns its own AST lookup logic. Falls back to the
 * last-known-good lookup table (still a 'resolved' outcome, just lower-confidence) when
 * the element or a matching resolver can't be found — deterministic AST resolution
 * genuinely either finds the node or it doesn't (Decision 3), so a per-issue
 * LOCATING -> FAILED_ISSUE transition is reserved for the one case where resolution
 * itself breaks unexpectedly, not for the routine case the fallback table already
 * exists to cover.
 */
function resolveIssue(issue: DetectedIssue, captures: RunCapture[], index: SourceIndex): LocationResolutionResult {
  try {
    const capture = captures.find((c) => c.route === issue.route && c.viewport === issue.viewport);
    const element = capture?.elements.find((candidate) => candidate.selector === issue.elementSelector);
    const resolver = resolverRegistry.find((candidate) => candidate.type === issue.type);

    const codeLocation = element && resolver ? resolver.resolve(issue, element, index) : getFallbackLocation(issue);
    return { issueId: issue.id, status: 'resolved', codeLocation };
  } catch (error) {
    return {
      issueId: issue.id,
      status: 'unresolved',
      reason: `Location resolution failed unexpectedly: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/**
 * Resolves every real DetectedIssue from Detection's output in one batch pass, using
 * one shared source index built once for the whole run. Must complete fully (every
 * issue attempted) before PLANNING begins — PLANNING never sees a partial result set.
 */
export async function locateAll(issues: DetectedIssue[], captures: RunCapture[]): Promise<LocationResolutionResult[]> {
  const index = getSourceIndex();
  return issues.map((issue) => resolveIssue(issue, captures, index));
}
