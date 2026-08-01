import type { CodeLocation, IssueGroup, SourceReference } from '../../../src/types/index.js';

export function makeReference(overrides: Partial<SourceReference> = {}): SourceReference {
  return {
    role: 'template',
    filePath: 'playground/src/components/Widget.tsx',
    lineRange: [1, 1],
    description: 'A widget element.',
    groupingKey: true,
    editTarget: true,
    ...overrides,
  };
}

export function makeCodeLocation(overrides: Partial<CodeLocation> = {}): CodeLocation {
  return {
    issueId: 'issue-1',
    componentName: 'Widget',
    references: [makeReference()],
    componentHierarchy: [],
    confidence: 1,
    resolutionMethod: 'ast',
    ...overrides,
  };
}

export function makeGroup(overrides: Partial<IssueGroup> = {}): IssueGroup {
  return {
    id: 'group-test',
    issueIds: ['issue-1'],
    codeLocation: makeCodeLocation(),
    hypothesizedRootCause: 'test root cause',
    observationSummary: { affectedRoutes: ['/'], affectedViewports: ['desktop'], observationCount: 1 },
    ...overrides,
  };
}
