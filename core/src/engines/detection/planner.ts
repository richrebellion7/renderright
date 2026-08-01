// Real Planning engine (Milestone 6): 100% deterministic grouping, conflict detection,
// repair ordering, and rationale generation — no LLM calls, no external service calls,
// no non-determinism anywhere (no timestamps in IDs, no random ordering). Correlates
// resolved issues into IssueGroups by CodeLocation identity, a signal Code Intelligence
// (Milestone 5) already produces deterministically, rather than by DetectedIssue.type —
// see docs/repo-state.md for why type-based grouping was a latent bug, not just a stub
// limitation.
//
// Milestone 7: keys off the reference marked `groupingKey`, not a single flag
// conflating grouping identity with repair target (see SourceReference's doc comment)
// — those are different questions, and Planning only ever cares about the former.
import type {
  CodeLocation,
  ConflictWarning,
  DetectedIssue,
  IssueGroup,
  LocationResolutionResult,
  RepairPlan,
  SourceReference,
} from '../../types/index.js';

type ResolvedLocation = Extract<LocationResolutionResult, { status: 'resolved' }>;

/** The reference Planning groups and conflict-checks by. */
function getGroupingReference(codeLocation: CodeLocation): SourceReference {
  const groupingReference = codeLocation.references.find((reference) => reference.groupingKey);
  if (!groupingReference) {
    throw new Error(`CodeLocation for issue "${codeLocation.issueId}" has no reference marked groupingKey.`);
  }
  return groupingReference;
}

/** Stable grouping key string: two resolutions are the same logical defect iff this matches. */
function computeGroupingKey(reference: SourceReference): string {
  return `${reference.filePath}:${reference.lineRange[0]}-${reference.lineRange[1]}`;
}

/**
 * A deterministic id derived purely from the grouping reference's file+line content —
 * never an incrementing counter, never anything a downstream consumer should hardcode
 * against (every consumer must treat IssueGroup.id as opaque).
 */
function deriveGroupId(reference: SourceReference): string {
  const baseName = reference.filePath.split('/').pop() ?? reference.filePath;
  const slug = baseName.replace(/\.[^.]+$/, '').toLowerCase();
  return `group-${slug}-${reference.lineRange[0]}-${reference.lineRange[1]}`;
}

function compareGroupIds(a: IssueGroup, b: IssueGroup): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * A templated, deterministic explanation built entirely from already-known structured
 * fields: componentName, the grouping reference's description, and — when the location
 * was reached via more than one render path — every observed path.
 */
function buildRootCause(codeLocation: CodeLocation, groupingReference: SourceReference): string {
  let text = `${codeLocation.componentName}: ${groupingReference.description}`;
  if (codeLocation.componentHierarchy.length > 1) {
    const paths = codeLocation.componentHierarchy
      .map((path) => path.map((entry) => entry.componentName).join(' -> '))
      .join('; ');
    text += ` Observed via ${codeLocation.componentHierarchy.length} distinct render paths: ${paths}.`;
  }
  return text;
}

function rangesOverlap(a: readonly [number, number], b: readonly [number, number]): boolean {
  return a[0] <= b[1] && b[0] <= a[1];
}

/**
 * Pairwise comparison of every group's grouping-reference interval against every other
 * group's — O(n^2), trivially fast at this project's single-digit group counts. Two
 * groups conflict when their grouping references share a filePath and their lineRanges
 * overlap; detection and reporting only, per Decision 7 — conflicted groups still
 * proceed independently through repairOrder.
 */
function detectConflicts(groups: IssueGroup[]): ConflictWarning[] {
  const conflicts: ConflictWarning[] = [];

  for (let i = 0; i < groups.length; i += 1) {
    for (let j = i + 1; j < groups.length; j += 1) {
      const a = getGroupingReference(groups[i].codeLocation);
      const b = getGroupingReference(groups[j].codeLocation);
      if (a.filePath === b.filePath && rangesOverlap(a.lineRange, b.lineRange)) {
        conflicts.push({
          groupIds: [groups[i].id, groups[j].id],
          filePath: a.filePath,
          description:
            `Groups "${groups[i].id}" and "${groups[j].id}" both target overlapping lines in ${a.filePath} ` +
            `(${a.lineRange[0]}-${a.lineRange[1]} vs ${b.lineRange[0]}-${b.lineRange[1]}).`,
        });
      }
    }
  }

  return conflicts;
}

function buildRationale(resolvedCount: number, groups: IssueGroup[], conflicts: ConflictWarning[]): string {
  const conflictNote =
    conflicts.length === 0
      ? 'no location conflicts were detected between groups'
      : `${conflicts.length} location conflict(s) were detected between groups (see RepairPlan.conflicts)`;

  return (
    `${resolvedCount} resolved issue${resolvedCount === 1 ? '' : 's'} correlated by shared source location into ` +
    `${groups.length} issue group${groups.length === 1 ? '' : 's'}; ${conflictNote}. Repair order is sorted by ` +
    'corroborating observation count (descending), tie-broken by group id (ascending), for full ' +
    'reproducibility across runs.'
  );
}

/**
 * Groups resolved issues into IssueGroups, keyed by grouping-reference filePath +
 * lineRange equality; detects conflicts between groups' grouping-reference intervals;
 * decides a deterministic repair order; and generates an auditable rationale. See
 * docs/repo-state.md Section 9 for the full responsibility boundary this respects:
 * Planning never parses source, generates patches, reviews anything, verifies
 * anything, or re-examines Detection's findings — every resolved issue it receives is
 * treated as a fact to correlate, not a claim to re-evaluate.
 */
export async function planRepairs(
  issues: DetectedIssue[],
  resolvedLocations: ResolvedLocation[],
): Promise<RepairPlan> {
  const issuesById = new Map(issues.map((issue) => [issue.id, issue]));

  interface GroupBuilder {
    id: string;
    issueIds: string[];
    codeLocation: CodeLocation;
    groupingReference: SourceReference;
  }
  const buildersByKey = new Map<string, GroupBuilder>();

  for (const result of resolvedLocations) {
    const issue = issuesById.get(result.issueId);
    if (!issue) continue; // Every resolved result is expected to reference a real issue.

    const groupingReference = getGroupingReference(result.codeLocation);
    const key = computeGroupingKey(groupingReference);

    let builder = buildersByKey.get(key);
    if (!builder) {
      builder = {
        id: deriveGroupId(groupingReference),
        issueIds: [],
        codeLocation: result.codeLocation,
        groupingReference,
      };
      buildersByKey.set(key, builder);
    }
    builder.issueIds.push(issue.id);
  }

  const groups: IssueGroup[] = [...buildersByKey.values()]
    .map((builder): IssueGroup => {
      const memberIssues = builder.issueIds.map((id) => issuesById.get(id)!);
      const affectedRoutes = [...new Set(memberIssues.map((issue) => issue.route))].sort();
      const affectedViewports = [...new Set(memberIssues.map((issue) => issue.viewport))].sort();

      return {
        id: builder.id,
        issueIds: builder.issueIds,
        codeLocation: builder.codeLocation,
        hypothesizedRootCause: buildRootCause(builder.codeLocation, builder.groupingReference),
        observationSummary: {
          affectedRoutes,
          affectedViewports,
          observationCount: memberIssues.length,
        },
      };
    })
    .sort(compareGroupIds);

  const conflicts = detectConflicts(groups);

  const repairOrder = [...groups]
    .sort((a, b) => {
      const byObservationCount = b.observationSummary.observationCount - a.observationSummary.observationCount;
      return byObservationCount !== 0 ? byObservationCount : compareGroupIds(a, b);
    })
    .map((group) => group.id);

  return {
    groups,
    repairOrder,
    rationale: buildRationale(resolvedLocations.length, groups, conflicts),
    conflicts,
  };
}
